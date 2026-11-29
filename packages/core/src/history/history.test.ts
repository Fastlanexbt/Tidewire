import type { PaymentLinkStatus, PaymentStatus, PrismaClient } from '@tidewire/db';
import { bigIntToDecimal } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ValidationError } from '../errors';
import { parseAmount } from '../money';
import { createOrgFixture, makeCtx, randomAddress, randomTxHash } from '../testing';
import { listHistory } from './service';

/**
 * The Individual's history against a fixture computed by hand. Each row below says whether it must appear and under which
 * tab; a second organization's rows must never appear for the first.
 */

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

const at = (iso: string) => new Date(`${iso}Z`);
const usd = (text: string) => parseAmount(text);

async function payment(
  orgId: string,
  p: {
    direction: 'IN' | 'OUT';
    status: PaymentStatus;
    amount: string;
    fee?: string;
    created: string;
    recipientId?: string;
    invoiceId?: string;
    payer?: string;
    txHash?: string;
    description?: string;
  },
) {
  const amount = usd(p.amount);
  const fee = usd(p.fee ?? '0');
  return db.payment.create({
    data: {
      organizationId: orgId,
      direction: p.direction,
      kind: p.direction === 'IN' ? 'INVOICE' : 'TRANSFER',
      status: p.status,
      ref: randomTxHash(),
      chainId: 31337,
      tokenAddress: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
      tokenSymbol: 'mQUSDC',
      tokenDecimals: 6,
      quotedAmountUnits: bigIntToDecimal(amount),
      amountUnits: bigIntToDecimal(amount),
      feeUnits: bigIntToDecimal(fee),
      netUnits: bigIntToDecimal(p.direction === 'IN' ? amount - fee : amount + fee),
      feeBpsQuoted: 50,
      beneficiaryAddress: randomAddress(),
      payerAddress: p.payer ?? null,
      recipientId: p.recipientId ?? null,
      invoiceId: p.invoiceId ?? null,
      txHash: p.txHash ?? null,
      description: p.description ?? null,
      createdAt: at(p.created),
    },
  });
}

async function link(orgId: string, status: PaymentLinkStatus, created: string, title: string) {
  return db.paymentLink.create({
    data: {
      organizationId: orgId,
      slug: uid('slug'),
      title,
      amountUnits: bigIntToDecimal(usd('25.00')),
      status,
      createdById: 'test',
      createdAt: at(created),
    },
  });
}

async function fixture() {
  const org = await createOrgFixture(db, { members: { owner: 'OWNER' } });
  const orgId = org.orgId;
  const recipient = await db.recipient.create({
    data: {
      organizationId: orgId,
      type: 'INDIVIDUAL',
      name: 'Chidi Okafor',
      email: 'chidi@example.test',
      chainId: 31337,
      walletAddress: randomAddress(),
    },
  });
  const customer = await db.customer.create({
    data: { organizationId: orgId, name: 'Acme Studio', email: 'ap@acme.example' },
  });
  const invoice = await db.invoice.create({
    data: {
      organizationId: orgId,
      customerId: customer.id,
      publicId: uid('pub'),
      number: uid('INV'),
      status: 'SENT',
      issueDate: at('2026-11-01T00:00:00'),
      dueDate: at('2026-12-01T00:00:00'),
      subtotalUnits: bigIntToDecimal(usd('100.00')),
      totalUnits: bigIntToDecimal(usd('100.00')),
      createdById: 'test',
    },
  });
  const hash = randomTxHash();
  // SHOWN (newest first): R2 SETTLING in 11-24 10:00, link PAID 11-23, R1 COMPLETED 11-22, S3 FAILED 11-21,
  //   S2 AWAITING_FUNDING 11-20, link ACTIVE 11-19, S1 COMPLETED 11-18
  await payment(orgId, {
    direction: 'IN',
    status: 'SETTLING',
    amount: '40.00',
    created: '2026-11-24T10:00:00',
    payer: randomAddress(),
  });
  const received = await payment(orgId, {
    direction: 'IN',
    status: 'COMPLETED',
    amount: '100.00',
    fee: '0.50',
    created: '2026-11-22T09:00:00',
    invoiceId: invoice.id,
    txHash: hash,
  });
  await payment(orgId, {
    direction: 'OUT',
    status: 'FAILED',
    amount: '5.00',
    created: '2026-11-21T09:00:00',
    recipientId: recipient.id,
  });
  await payment(orgId, {
    direction: 'OUT',
    status: 'AWAITING_FUNDING',
    amount: '7.00',
    created: '2026-11-20T09:00:00',
    recipientId: recipient.id,
  });
  const sent = await payment(orgId, {
    direction: 'OUT',
    status: 'COMPLETED',
    amount: '12.00',
    fee: '0.06',
    created: '2026-11-18T09:00:00',
    recipientId: recipient.id,
    txHash: randomTxHash(),
    description: 'Rent share',
  });
  await link(orgId, 'PAID', '2026-11-23T09:00:00', 'Logo design');
  await link(orgId, 'ACTIVE', '2026-11-19T09:00:00', 'Tutoring hour');
  // HIDDEN: not history
  await payment(orgId, {
    direction: 'OUT',
    status: 'DRAFT',
    amount: '1.00',
    created: '2026-11-17T09:00:00',
  });
  await payment(orgId, {
    direction: 'OUT',
    status: 'CANCELLED',
    amount: '1.00',
    created: '2026-11-17T08:00:00',
  });
  await payment(orgId, {
    direction: 'OUT',
    status: 'EXPIRED',
    amount: '1.00',
    created: '2026-11-17T07:00:00',
  });
  await payment(orgId, {
    direction: 'IN',
    status: 'AWAITING_FUNDING',
    amount: '1.00',
    created: '2026-11-17T06:00:00',
  });
  await payment(orgId, {
    direction: 'IN',
    status: 'EXPIRED',
    amount: '1.00',
    created: '2026-11-17T05:00:00',
  });

  // Another person's activity: never visible.
  const other = await createOrgFixture(db, { members: { owner: 'OWNER' } });
  await payment(other.orgId, {
    direction: 'OUT',
    status: 'COMPLETED',
    amount: '999.00',
    created: '2026-11-25T09:00:00',
  });
  await payment(other.orgId, {
    direction: 'IN',
    status: 'COMPLETED',
    amount: '888.00',
    created: '2026-11-25T08:00:00',
  });
  await link(other.orgId, 'ACTIVE', '2026-11-25T07:00:00', 'Not yours');

  const ctx = makeCtx(
    db,
    { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER', emailVerified: true },
    orgId,
  ).ctx;
  return { ctx, orgId, hash, sent, received };
}

describe('listHistory', () => {
  it('All: sent, received and requests together, newest first, and only the person’s own', async () => {
    const { ctx } = await fixture();
    const page = await listHistory(ctx, { filter: 'all', limit: 50 });
    expect(page.nextCursor).toBeNull();
    expect(page.data.map((e) => `${e.type}:${e.status}`)).toEqual([
      'RECEIVED:SETTLING',
      'REQUEST:PAID',
      'RECEIVED:COMPLETED',
      'SENT:FAILED',
      'SENT:AWAITING_FUNDING',
      'REQUEST:ACTIVE',
      'SENT:COMPLETED',
    ]);
    const times = page.data.map((e) => e.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('Sent: only outgoing payments that were submitted, with who they went to and what was paid (amount + fee)', async () => {
    const { ctx } = await fixture();
    const page = await listHistory(ctx, { filter: 'sent', limit: 50 });
    expect(page.data.map((e) => e.status)).toEqual(['FAILED', 'AWAITING_FUNDING', 'COMPLETED']);
    const completed = page.data[2];
    expect(completed?.type).toBe('SENT');
    expect(completed?.counterpartyName).toBe('Chidi Okafor');
    expect(completed?.counterpartyEmail).toBe('chidi@example.test');
    expect(completed?.counterpartyAddress).not.toBeNull();
    expect(completed?.amountUnits).toBe(usd('12.06'));
    expect(completed?.detail).toBe('Rent share');
    expect(completed?.txHash).not.toBeNull();
  });

  it('Received: money coming in, not a checkout that is still waiting for the payer; shows what the person receives (after the fee)', async () => {
    const { ctx, hash } = await fixture();
    const page = await listHistory(ctx, { filter: 'received', limit: 50 });
    expect(page.data.map((e) => e.status)).toEqual(['SETTLING', 'COMPLETED']);
    const done = page.data[1];
    expect(done?.type).toBe('RECEIVED');
    expect(done?.counterpartyName).toBe('Acme Studio');
    expect(done?.counterpartyEmail).toBe('ap@acme.example');
    expect(done?.amountUnits).toBe(usd('99.50'));
    expect(done?.txHash).toBe(hash);
    // A payer's wallet is the counterparty while nothing else is known.
    expect(page.data[0]?.counterpartyName).toBeNull();
    expect(page.data[0]?.counterpartyAddress).toMatch(/^0x[0-9a-f]{40}$/);
  });

  it('Requests: the payment links, with their titles, amounts and statuses', async () => {
    const { ctx } = await fixture();
    const page = await listHistory(ctx, { filter: 'requests', limit: 50 });
    expect(page.data.map((e) => [e.detail, e.status, e.amountUnits])).toEqual([
      ['Logo design', 'PAID', usd('25.00')],
      ['Tutoring hour', 'ACTIVE', usd('25.00')],
    ]);
    expect(page.data.every((e) => e.type === 'REQUEST' && e.txHash === null)).toBe(true);
  });

  it('pages of any size add up to the full list: no row repeated, none skipped, including rows created at the same instant', async () => {
    const { ctx, orgId } = await fixture();
    // Three more rows at one identical instant, so only the id breaks the tie.
    for (let i = 0; i < 3; i++) {
      await payment(orgId, {
        direction: 'OUT',
        status: 'COMPLETED',
        amount: '1.00',
        created: '2026-11-16T09:00:00',
      });
    }
    await link(orgId, 'ACTIVE', '2026-11-16T09:00:00', 'Same instant');
    const all = await listHistory(ctx, { filter: 'all', limit: 50 });
    expect(all.data).toHaveLength(11);
    for (const size of [1, 2, 3, 4, 10]) {
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let guard = 0; guard < 20; guard++) {
        const page = await listHistory(ctx, { filter: 'all', limit: size, cursor });
        seen.push(...page.data.map((e) => e.key));
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      expect(seen, `page size ${size}`).toEqual(all.data.map((e) => e.key));
    }
  });

  it('20 a page: the 21st item is behind a cursor', async () => {
    const { ctx, orgId } = await fixture();
    for (let i = 0; i < 20; i++) {
      await payment(orgId, {
        direction: 'OUT',
        status: 'COMPLETED',
        amount: '1.00',
        created: `2026-11-10T09:${String(i).padStart(2, '0')}:00`,
      });
    }
    const first = await listHistory(ctx, { filter: 'sent', limit: 20 });
    expect(first.data).toHaveLength(20);
    expect(first.nextCursor).not.toBeNull();
    const second = await listHistory(ctx, {
      filter: 'sent',
      limit: 20,
      cursor: first.nextCursor as string,
    });
    expect(second.data).toHaveLength(3);
    expect(second.nextCursor).toBeNull();
  });

  it('an organization with no activity gets an empty page for every tab', async () => {
    const lonely = await createOrgFixture(db, { members: { owner: 'OWNER' } });
    const ctx = makeCtx(
      db,
      { kind: 'user', userId: lonely.userIds.owner as string, role: 'OWNER', emailVerified: true },
      lonely.orgId,
    ).ctx;
    for (const filter of ['all', 'sent', 'received', 'requests'] as const) {
      expect(await listHistory(ctx, { filter, limit: 20 })).toEqual({ data: [], nextCursor: null });
    }
  });

  it('refuses a malformed cursor', async () => {
    const { ctx } = await fixture();
    await expect(
      listHistory(ctx, { filter: 'all', limit: 20, cursor: "1'; drop table" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
