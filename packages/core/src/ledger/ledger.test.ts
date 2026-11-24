import type { PrismaClient } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UnbalancedLedgerError } from '../errors';
import { createOrgFixture } from '../testing';
import {
  ACCOUNT_DEFS,
  ORG_ACCOUNT_CODES,
  accountBalance,
  assertBalanced,
  ensureOrgAccounts,
  getAccount,
  post,
  postInSettlement,
  postInternalOut,
  postOutSettlement,
  postReceived,
  postSettlementFor,
} from './index';

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

const newOrg = async () => (await createOrgFixture(db, { members: {} })).orgId;
const key = () => uid('payment');
const at = new Date('2026-11-24T12:00:05.000Z');

/** The lines of one ledger transaction as `account side units`, plus its trial-balance check. */
async function lines(idempotencyKey: string) {
  const tx = await db.ledgerTransaction.findUniqueOrThrow({
    where: { idempotencyKey },
    include: { entries: { include: { account: true } } },
  });
  const rows = tx.entries.map((e) => ({
    account: e.account.code,
    org: e.account.organizationId,
    side: e.side,
    units: decimalToBigInt(e.amountUnits),
  }));
  const debits = rows.filter((r) => r.side === 'DEBIT').reduce((s, r) => s + r.units, 0n);
  const credits = rows.filter((r) => r.side === 'CREDIT').reduce((s, r) => s + r.units, 0n);
  return { rows, debits, credits, balanced: debits === credits };
}
const line = (
  rows: { account: string; side: string; units: bigint }[],
  account: string,
  side: 'DEBIT' | 'CREDIT',
) => rows.find((r) => r.account === account && r.side === side)?.units;

describe.concurrent('accounts', () => {
  it('ensureOrgAccounts creates every org account once, idempotently, with the right normal side', async () => {
    const org = (await db.organization.create({ data: { name: 'x', slug: uid('o') } })).id;
    const first = await ensureOrgAccounts(db, org);
    const second = await ensureOrgAccounts(db, org);
    expect(first).toHaveLength(ORG_ACCOUNT_CODES.length);
    expect(second.map((a) => a.id).sort()).toEqual(first.map((a) => a.id).sort());
    for (const a of first)
      expect(a.normalSide).toBe(ACCOUNT_DEFS[a.code as keyof typeof ACCOUNT_DEFS].side);
    expect(await db.ledgerAccount.count({ where: { organizationId: org } })).toBe(
      ORG_ACCOUNT_CODES.length,
    );
  });

  it('refuses a scope mismatch (an org code with no org, or a platform code with an org)', async () => {
    await expect(getAccount(db, 'org:wallet_clearing', null)).rejects.toThrow(/org-scoped/);
    await expect(getAccount(db, 'platform:fee_revenue', await newOrg())).rejects.toThrow(
      /platform-scoped/,
    );
  });

  it('racing creators of the SAME platform account end up with exactly one row', async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, () => getAccount(db, 'platform:fee_revenue', null)),
    );
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(
      await db.ledgerAccount.count({
        where: { organizationId: null, code: 'platform:fee_revenue' },
      }),
    ).toBe(1);
  });
});

describe.concurrent('post()', () => {
  it('writes a balanced transaction and is idempotent per key', async () => {
    const org = await newOrg();
    const k = key();
    const input = {
      idempotencyKey: k,
      description: 'test',
      occurredAt: at,
      entries: [
        {
          account: 'org:wallet_clearing' as const,
          organizationId: org,
          side: 'DEBIT' as const,
          units: 100n,
        },
        {
          account: 'org:revenue_collected' as const,
          organizationId: org,
          side: 'CREDIT' as const,
          units: 100n,
        },
      ],
    };
    const first = await post(db, input);
    const again = await post(db, input);
    expect(first.created).toBe(true);
    expect(again).toEqual({ transactionId: first.transactionId, created: false });
    const l = await lines(k);
    expect(l.rows).toHaveLength(2); // not 4: the replay wrote nothing
    expect(l.balanced).toBe(true);
  });

  it('refuses an unbalanced posting BEFORE writing anything', async () => {
    const org = await newOrg();
    const k = key();
    await expect(
      post(db, {
        idempotencyKey: k,
        description: 'bad',
        occurredAt: at,
        entries: [
          { account: 'org:wallet_clearing', organizationId: org, side: 'DEBIT', units: 100n },
          { account: 'org:revenue_collected', organizationId: org, side: 'CREDIT', units: 99n },
        ],
      }),
    ).rejects.toThrow(UnbalancedLedgerError);
    expect(await db.ledgerTransaction.count({ where: { idempotencyKey: k } })).toBe(0);
  });

  it('assertBalanced rejects too few entries and non-positive amounts', () => {
    const e = (side: 'DEBIT' | 'CREDIT', units: bigint) => ({
      account: 'org:wallet_clearing' as const,
      organizationId: 'o',
      side,
      units,
    });
    expect(() => assertBalanced([e('DEBIT', 1n)])).toThrow(RangeError);
    expect(() => assertBalanced([e('DEBIT', 0n), e('CREDIT', 0n)])).toThrow(RangeError);
    expect(() => assertBalanced([e('DEBIT', -1n), e('CREDIT', -1n)])).toThrow(RangeError);
    expect(() => assertBalanced([e('DEBIT', 5n), e('CREDIT', 5n)])).not.toThrow();
  });

  it('racing posts with the same key write exactly one transaction', async () => {
    const org = await newOrg();
    const k = key();
    const input = {
      idempotencyKey: k,
      description: 'race',
      occurredAt: at,
      entries: [
        {
          account: 'org:wallet_clearing' as const,
          organizationId: org,
          side: 'DEBIT' as const,
          units: 7n,
        },
        {
          account: 'org:revenue_collected' as const,
          organizationId: org,
          side: 'CREDIT' as const,
          units: 7n,
        },
      ],
    };
    const results = await Promise.all([post(db, input), post(db, input), post(db, input)]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.transactionId)).size).toBe(1);
    expect((await lines(k)).rows).toHaveLength(2);
  });
});

describe.concurrent('settlement postings (PAYMENT_ENGINE.md §5, cash basis)', () => {
  const A = 1_250_500_000n; // 1,250.50
  const F = 6_252_500n; // 0.50%

  it('IN settlement (invoice or link): DR wallet_clearing A−F, DR fees_paid F, CR revenue_collected A, platform fee pair', async () => {
    const org = await newOrg();
    const id = key();
    await postInSettlement(db, {
      paymentId: id,
      organizationId: org,
      amountUnits: A,
      feeUnits: F,
      occurredAt: at,
    });
    const l = await lines(`payment:${id}:settle`);
    expect(l.balanced).toBe(true);
    expect(l.debits).toBe(A + F);
    expect(line(l.rows, 'org:wallet_clearing', 'DEBIT')).toBe(A - F);
    expect(line(l.rows, 'org:fees_paid', 'DEBIT')).toBe(F);
    expect(line(l.rows, 'org:revenue_collected', 'CREDIT')).toBe(A);
    expect(line(l.rows, 'platform:fee_clearing', 'DEBIT')).toBe(F);
    expect(line(l.rows, 'platform:fee_revenue', 'CREDIT')).toBe(F);
    expect((await accountBalance(db, 'org:revenue_collected', org)).balance).toBe(A);
    expect((await accountBalance(db, 'org:wallet_clearing', org)).balance).toBe(A - F);
  });

  it('IN settlement with a zero fee posts no fee lines and still balances', async () => {
    const org = await newOrg();
    const id = key();
    await postInSettlement(db, {
      paymentId: id,
      organizationId: org,
      amountUnits: 199n,
      feeUnits: 0n,
      occurredAt: at,
    });
    const l = await lines(`payment:${id}:settle`);
    expect(l.rows).toHaveLength(2);
    expect(l.balanced).toBe(true);
  });

  it('OUT settlement: DR payouts_sent A, DR fees_paid F, CR wallet_clearing A+F, platform fee pair', async () => {
    const org = await newOrg();
    const id = key();
    await postOutSettlement(db, {
      paymentId: id,
      organizationId: org,
      amountUnits: A,
      feeUnits: F,
      occurredAt: at,
    });
    const l = await lines(`payment:${id}:settle`);
    expect(l.balanced).toBe(true);
    expect(l.debits).toBe(A + 2n * F); // the PAYMENT_ENGINE.md note: debits A+2F
    expect(line(l.rows, 'org:payouts_sent', 'DEBIT')).toBe(A);
    expect(line(l.rows, 'org:wallet_clearing', 'CREDIT')).toBe(A + F);
    expect(line(l.rows, 'org:fees_paid', 'DEBIT')).toBe(F);
    expect((await accountBalance(db, 'org:wallet_clearing', org)).balance).toBe(-(A + F)); // the wallet lost A+F
  });

  it('INTERNAL_TRANSFER sender: the principal goes to internal_transfers_out, not payouts_sent', async () => {
    const org = await newOrg();
    const id = key();
    await postInternalOut(db, {
      paymentId: id,
      organizationId: org,
      amountUnits: A,
      feeUnits: F,
      occurredAt: at,
    });
    const l = await lines(`payment:${id}:settle`);
    expect(l.balanced).toBe(true);
    expect(line(l.rows, 'org:internal_transfers_out', 'DEBIT')).toBe(A);
    expect(line(l.rows, 'org:payouts_sent', 'DEBIT')).toBeUndefined();
    expect(line(l.rows, 'org:wallet_clearing', 'CREDIT')).toBe(A + F);
  });

  it.each([
    ['TRANSFER', 'org:transfers_received'],
    ['INTERNAL_TRANSFER', 'org:internal_transfers_in'],
  ] as const)(
    '%s receiver side: DR wallet_clearing A, CR %s A, keyed on the SENDER payment',
    async (kind, creditAccount) => {
      const receiver = await newOrg();
      const senderPaymentId = key();
      await postReceived(db, {
        senderPaymentId,
        mirrorPaymentId: 'mirror-1',
        receiverOrganizationId: receiver,
        amountUnits: A,
        occurredAt: at,
        kind,
      });
      const l = await lines(`payment:${senderPaymentId}:settle:recv`);
      expect(l.balanced).toBe(true);
      expect(l.rows).toHaveLength(2);
      expect(line(l.rows, 'org:wallet_clearing', 'DEBIT')).toBe(A);
      expect(line(l.rows, creditAccount, 'CREDIT')).toBe(A);
    },
  );

  it('postSettlementFor routes every payment kind to the right posting (invoices AND links credit revenue)', async () => {
    const expectations = [
      ['INVOICE', 'org:revenue_collected', 'CREDIT'],
      ['PAYMENT_LINK', 'org:revenue_collected', 'CREDIT'],
      ['PAYOUT', 'org:payouts_sent', 'DEBIT'],
      ['BATCH_PAYOUT', 'org:payouts_sent', 'DEBIT'],
      ['TRANSFER', 'org:payouts_sent', 'DEBIT'],
      ['INTERNAL_TRANSFER', 'org:internal_transfers_out', 'DEBIT'],
    ] as const;
    for (const [kind, account, side] of expectations) {
      const org = await newOrg();
      const id = key();
      await postSettlementFor(db, kind, {
        paymentId: id,
        organizationId: org,
        amountUnits: 1_000_000n,
        feeUnits: 5_000n,
        occurredAt: at,
      });
      const l = await lines(`payment:${id}:settle`);
      expect(l.balanced, kind).toBe(true);
      expect(line(l.rows, account, side), kind).toBeDefined();
    }
  });

  it('the settlement posting is idempotent: replaying it never double-posts', async () => {
    const org = await newOrg();
    const id = key();
    const base = {
      paymentId: id,
      organizationId: org,
      amountUnits: A,
      feeUnits: F,
      occurredAt: at,
    };
    expect((await postInSettlement(db, base)).created).toBe(true);
    expect((await postInSettlement(db, base)).created).toBe(false);
    expect((await accountBalance(db, 'org:revenue_collected', org)).balance).toBe(A);
  });

  it('cash basis: an invoice that is sent, viewed or cancelled posts NOTHING to the ledger', async () => {
    const org = await createOrgFixture(db, { members: {} });
    const customer = await db.customer.create({ data: { organizationId: org.orgId, name: 'c' } });
    const invoice = await db.invoice.create({
      data: {
        organizationId: org.orgId,
        customerId: customer.id,
        publicId: uid('p'),
        number: uid('INV'),
        status: 'SENT',
        issueDate: at,
        dueDate: at,
        subtotalUnits: '5000000',
        totalUnits: '5000000',
        createdById: 'x',
      },
    });
    await db.invoice.update({ where: { id: invoice.id }, data: { status: 'CANCELLED' } });
    // No ledger entry exists for any account of this organization.
    expect(await db.ledgerEntry.count({ where: { account: { organizationId: org.orgId } } })).toBe(
      0,
    );
    for (const code of ORG_ACCOUNT_CODES)
      expect((await accountBalance(db, code, org.orgId)).balance).toBe(0n);
  });
});
