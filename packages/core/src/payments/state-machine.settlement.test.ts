import type { PrismaClient } from '@tidewire/db';
import { bigIntToDecimal, decimalToBigInt } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '../context';
import { InvalidTransitionError } from '../errors';
import { accountBalance } from '../ledger';
import {
  as,
  createInvoice,
  createLink,
  createOrgFixture,
  createVerifiedWallet,
  eventFor,
  makeCtx,
  newPayment,
  randomAddress,
  randomTxHash,
  storeChainEvent,
} from '../testing';
import type { TestCtx } from '../testing';
import { applyChainEvent } from './apply-event';
import { mirrorRef } from './ref';
import { transition } from './state-machine';

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

const indexer = (base: TestCtx) => as(base, { kind: 'indexer' });
const pub = (orgId: string) => makeCtx(db, { kind: 'public' }, orgId);

/** The entries of a ledger transaction as "CODE:SIDE" → units. */
async function entriesOf(transactionId: string): Promise<Record<string, bigint>> {
  const rows = await db.ledgerEntry.findMany({
    where: { transactionId },
    include: { account: true },
  });
  return Object.fromEntries(
    rows.map((r) => [`${r.account.code}:${r.side}`, decimalToBigInt(r.amountUnits)]),
  );
}

const settledTxs = (paymentId: string) => db.ledgerTransaction.findMany({ where: { paymentId } });

const AMOUNT = 1_250_500_000n;
const FEE = 6_252_500n; // 50 bps of AMOUNT

describe.concurrent('chainSettled: invoices and links (IN, cash basis)', () => {
  it('invoice: ledger posts, invoice becomes PAID, payment completes in the same transaction', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
    const event = eventFor(p);
    const r = await transition(indexer(base), p.id, 'chainSettled', { event });
    expect(r).toMatchObject({
      from: 'AWAITING_FUNDING',
      to: 'COMPLETED',
      path: ['SETTLED_ON_CHAIN', 'COMPLETED'],
      noop: false,
    });
    expect(r.payment).toMatchObject({
      txHash: event.txHash,
      logIndex: 0,
      payerAddress: event.from,
    });
    expect(r.payment.settledAt).toEqual(event.blockTime);
    expect(r.payment.completedAt).not.toBeNull();

    const txs = await settledTxs(p.id);
    expect(txs).toHaveLength(1);
    expect(txs[0]?.idempotencyKey).toBe(`payment:${p.id}:settle`);
    expect(await entriesOf(txs[0]?.id as string)).toEqual({
      'org:wallet_clearing:DEBIT': AMOUNT - FEE,
      'org:fees_paid:DEBIT': FEE,
      'org:revenue_collected:CREDIT': AMOUNT,
      'platform:fee_clearing:DEBIT': FEE,
      'platform:fee_revenue:CREDIT': FEE,
    });
    expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(AMOUNT);
    expect((await accountBalance(db, 'org:wallet_clearing', org.orgId)).balance).toBe(AMOUNT - FEE);

    const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(inv.status).toBe('PAID');
    expect(decimalToBigInt(inv.paidUnits)).toBe(AMOUNT);
    expect(inv.paidAt).toEqual(event.blockTime);
  });

  it('cash basis: nothing is posted before settlement, and an unpaid invoice has no revenue', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT);
    const p = await newPayment(pub(org.orgId), org.orgId, { invoiceId: invoice.id });
    expect(await settledTxs(p.id)).toHaveLength(0);
    expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(0n);
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('SENT');
  });

  it('settlement records the ON-CHAIN amount and fee, and writes PaymentEvent + notify job, but no audit row', async () => {
    const org = await createOrgFixture(db);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId);
    await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    const events = await db.paymentEvent.findMany({
      where: { paymentId: p.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => `${e.fromStatus ?? 'null'}>${e.toStatus}:${e.source}`)).toEqual([
      'null>AWAITING_FUNDING:USER',
      'AWAITING_FUNDING>SETTLED_ON_CHAIN:INDEXER',
      'SETTLED_ON_CHAIN>COMPLETED:SYSTEM',
    ]);
    expect(events[1]?.data).toMatchObject({
      trigger: 'chainSettled',
      amountUnits: AMOUNT.toString(),
      feeUnits: FEE.toString(),
    });
    expect(base.jobs.named('notify').map((j) => j.singletonKey)).toEqual([
      `payment:${p.id}:SETTLED_ON_CHAIN`,
      `payment:${p.id}:COMPLETED`,
    ]);
    expect(await db.auditLog.count({ where: { targetId: p.id } })).toBe(0);
  });

  it('settles from SETTLING too (the payer reported the transaction first)', async () => {
    const org = await createOrgFixture(db);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId);
    await transition(base.ctx, p.id, 'reportTx', { txHash: randomTxHash(), ref: p.ref });
    const r = await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    expect(r).toMatchObject({ from: 'SETTLING', to: 'COMPLETED' });
  });

  it('single-use link: the link closes (PAID) and counts the payment', async () => {
    const org = await createOrgFixture(db);
    const link = await createLink(db, org.orgId, AMOUNT, { singleUse: true });
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId, { kind: 'PAYMENT_LINK', paymentLinkId: link.id });
    const r = await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    expect(r.to).toBe('COMPLETED');
    expect(await db.paymentLink.findUniqueOrThrow({ where: { id: link.id } })).toMatchObject({
      status: 'PAID',
      paymentsCount: 1,
    });
    // Revenue is posted for links as well (cash basis, ADR-007).
    expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(AMOUNT);
  });

  it('reusable link: stays ACTIVE and counts every payment', async () => {
    const org = await createOrgFixture(db);
    const link = await createLink(db, org.orgId, AMOUNT, { singleUse: false });
    const base = pub(org.orgId);
    for (let i = 0; i < 2; i++) {
      const p = await newPayment(base, org.orgId, { kind: 'PAYMENT_LINK', paymentLinkId: link.id });
      await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    }
    expect(await db.paymentLink.findUniqueOrThrow({ where: { id: link.id } })).toMatchObject({
      status: 'ACTIVE',
      paymentsCount: 2,
    });
    expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(
      AMOUNT * 2n,
    );
  });

  it('a link tied to an invoice also pays the invoice', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT);
    const link = await createLink(db, org.orgId, AMOUNT, { invoiceId: invoice.id });
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId, { kind: 'PAYMENT_LINK', paymentLinkId: link.id });
    await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PAID');
    expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(AMOUNT); // once, not twice
  });

  it('PARTIALLY_PAID is never set: an invoice is OPEN (SENT) or PAID', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT * 2n); // invoice larger than the intent
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId, { invoiceId: invoice.id }); // intent for half of it
    await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(inv.status).toBe('SENT');
    expect(decimalToBigInt(inv.paidUnits)).toBe(AMOUNT);
  });
});

describe.concurrent('chainSettled: OUT, TRANSFER, INTERNAL_TRANSFER', () => {
  it('payout: the fee is on top; payouts_sent A, wallet_clearing −(A+F)', async () => {
    const org = await createOrgFixture(db);
    const base = makeCtx(db, { kind: 'system' }, org.orgId);
    const p = await newPayment(base, org.orgId, {
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 1_000_000_000n,
      feeBps: 100,
    });
    const fee = 10_000_000n;
    const r = await transition(indexer(base), p.id, 'chainSettled', {
      event: eventFor(p, { fee }),
    });
    expect(r.to).toBe('COMPLETED');
    const [tx] = await settledTxs(p.id);
    expect(await entriesOf(tx?.id as string)).toEqual({
      'org:payouts_sent:DEBIT': 1_000_000_000n,
      'org:fees_paid:DEBIT': fee,
      'org:wallet_clearing:CREDIT': 1_000_000_000n + fee,
      'platform:fee_clearing:DEBIT': fee,
      'platform:fee_revenue:CREDIT': fee,
    });
    expect((await accountBalance(db, 'org:payouts_sent', org.orgId)).balance).toBe(1_000_000_000n);
    expect(r.payment.netUnits.toString()).toBe((1_000_000_000n + fee).toString());
  });

  it('TRANSFER to another Tidewire org: sender is OUT-posted, receiver gets transfers_received and a COMPLETED mirror payment', async () => {
    const [sender, receiver] = await Promise.all([createOrgFixture(db), createOrgFixture(db)]);
    const wallet = await createVerifiedWallet(db, receiver.orgId);
    const base = makeCtx(db, { kind: 'system' }, sender.orgId);
    const p = await newPayment(base, sender.orgId, {
      direction: 'OUT',
      kind: 'TRANSFER',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 100_000_000n,
      feeBps: 100,
      beneficiaryAddress: wallet.address,
    });
    const event = eventFor(p, { fee: 1_000_000n });
    const r = await transition(indexer(base), p.id, 'chainSettled', { event });
    expect(r.to).toBe('COMPLETED');

    const mirror = await db.payment.findFirstOrThrow({ where: { mirrorOfId: p.id } });
    expect(mirror).toMatchObject({
      organizationId: receiver.orgId,
      direction: 'IN',
      kind: 'TRANSFER',
      status: 'COMPLETED',
      ref: mirrorRef(p.ref),
      txHash: event.txHash,
      payerAddress: event.from,
    });
    expect(decimalToBigInt(mirror.amountUnits)).toBe(100_000_000n);
    expect(decimalToBigInt(mirror.feeUnits)).toBe(0n);
    expect(await db.paymentEvent.count({ where: { paymentId: mirror.id } })).toBe(1);

    const [recv] = await db.ledgerTransaction.findMany({ where: { paymentId: mirror.id } });
    expect(recv?.idempotencyKey).toBe(`payment:${p.id}:settle:recv`);
    expect(await entriesOf(recv?.id as string)).toEqual({
      'org:wallet_clearing:DEBIT': 100_000_000n,
      'org:transfers_received:CREDIT': 100_000_000n,
    });
    expect((await accountBalance(db, 'org:transfers_received', receiver.orgId)).balance).toBe(
      100_000_000n,
    );
    // The sender's side is the ordinary OUT posting.
    expect((await accountBalance(db, 'org:payouts_sent', sender.orgId)).balance).toBe(100_000_000n);
    // The receiver pays no fee.
    expect((await accountBalance(db, 'org:fees_paid', receiver.orgId)).balance).toBe(0n);
  });

  it('TRANSFER to an outside wallet: settles without a mirror or a receiver posting', async () => {
    const sender = await createOrgFixture(db);
    const base = makeCtx(db, { kind: 'system' }, sender.orgId);
    const p = await newPayment(base, sender.orgId, {
      direction: 'OUT',
      kind: 'TRANSFER',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 5_000_000n,
      feeBps: 0,
    });
    expect((await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) })).to).toBe(
      'COMPLETED',
    );
    expect(await db.payment.count({ where: { mirrorOfId: p.id } })).toBe(0);
    expect(
      await db.ledgerTransaction.count({
        where: { idempotencyKey: `payment:${p.id}:settle:recv` },
      }),
    ).toBe(0);
  });

  it("a wallet verified by the SENDER's own org does not count as a receiver", async () => {
    const sender = await createOrgFixture(db);
    const wallet = await createVerifiedWallet(db, sender.orgId);
    const base = makeCtx(db, { kind: 'system' }, sender.orgId);
    const p = await newPayment(base, sender.orgId, {
      direction: 'OUT',
      kind: 'TRANSFER',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 5_000_000n,
      feeBps: 0,
      beneficiaryAddress: wallet.address,
    });
    await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    expect(await db.payment.count({ where: { mirrorOfId: p.id } })).toBe(0);
  });

  it('an UNVERIFIED wallet of another org does not receive a mirror', async () => {
    const [sender, other] = await Promise.all([createOrgFixture(db), createOrgFixture(db)]);
    const address = randomAddress();
    await db.wallet.create({
      data: { organizationId: other.orgId, chainId: 31337, address, label: 'unverified' },
    });
    const base = makeCtx(db, { kind: 'system' }, sender.orgId);
    const p = await newPayment(base, sender.orgId, {
      direction: 'OUT',
      kind: 'TRANSFER',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 5_000_000n,
      feeBps: 0,
      beneficiaryAddress: address,
    });
    await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    expect(await db.payment.count({ where: { mirrorOfId: p.id } })).toBe(0);
  });

  it('INTERNAL_TRANSFER: sender internal_transfers_out, receiver internal_transfers_in, fee is a real cost to the sender', async () => {
    const [sender, receiver] = await Promise.all([createOrgFixture(db), createOrgFixture(db)]);
    const wallet = await createVerifiedWallet(db, receiver.orgId);
    const base = makeCtx(db, { kind: 'system' }, sender.orgId);
    const p = await newPayment(base, sender.orgId, {
      direction: 'OUT',
      kind: 'INTERNAL_TRANSFER',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 200_000_000n,
      feeBps: 50,
      beneficiaryAddress: wallet.address,
    });
    const fee = 1_000_000n;
    await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p, { fee }) });
    const [tx] = await settledTxs(p.id);
    expect(await entriesOf(tx?.id as string)).toEqual({
      'org:internal_transfers_out:DEBIT': 200_000_000n,
      'org:fees_paid:DEBIT': fee,
      'org:wallet_clearing:CREDIT': 200_000_000n + fee,
      'platform:fee_clearing:DEBIT': fee,
      'platform:fee_revenue:CREDIT': fee,
    });
    expect((await accountBalance(db, 'org:internal_transfers_in', receiver.orgId)).balance).toBe(
      200_000_000n,
    );
    const mirror = await db.payment.findFirstOrThrow({ where: { mirrorOfId: p.id } });
    expect(mirror).toMatchObject({
      organizationId: receiver.orgId,
      kind: 'INTERNAL_TRANSFER',
      status: 'COMPLETED',
    });
  });

  it('INTERNAL_TRANSFER with no single receiving org is refused (internal_receiver_not_found)', async () => {
    const sender = await createOrgFixture(db);
    const base = makeCtx(db, { kind: 'system' }, sender.orgId);
    const p = await newPayment(base, sender.orgId, {
      direction: 'OUT',
      kind: 'INTERNAL_TRANSFER',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 5_000_000n,
      feeBps: 0,
    });
    await expect(
      transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) }),
    ).rejects.toThrow(/internal_receiver_not_found/);
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'AWAITING_FUNDING',
    );
    expect(await settledTxs(p.id)).toHaveLength(0);
  });

  it('INTERNAL_TRANSFER whose wallet is verified by TWO other orgs is ambiguous and refused', async () => {
    const [sender, a, b] = await Promise.all([
      createOrgFixture(db),
      createOrgFixture(db),
      createOrgFixture(db),
    ]);
    const address = randomAddress();
    await Promise.all([
      createVerifiedWallet(db, a.orgId, address),
      createVerifiedWallet(db, b.orgId, address),
    ]);
    const base = makeCtx(db, { kind: 'system' }, sender.orgId);
    const p = await newPayment(base, sender.orgId, {
      direction: 'OUT',
      kind: 'INTERNAL_TRANSFER',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 5_000_000n,
      feeBps: 0,
      beneficiaryAddress: address,
    });
    await expect(
      transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) }),
    ).rejects.toThrow(/internal_receiver_not_found/);
  });
});

describe.concurrent('chainSettled: who may say money moved, and replay safety', () => {
  it('ONLY the indexer can trigger chainSettled (users, admins, public, system, reconciler, provider cannot)', async () => {
    const org = await createOrgFixture(db, { members: { owner: 'OWNER' } });
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId);
    const event = eventFor(p);
    const actors: Actor[] = [
      { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
      { kind: 'admin', userId: org.userIds.owner as string },
      { kind: 'public' },
      { kind: 'system' },
      { kind: 'reconciler' },
      { kind: 'provider' },
    ];
    for (const actor of actors) {
      await expect(
        transition(as(base, actor, org.orgId), p.id, 'chainSettled', { event }),
        actor.kind,
      ).rejects.toThrow(InvalidTransitionError);
    }
    expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe(
      'AWAITING_FUNDING',
    );
    expect(await settledTxs(p.id)).toHaveLength(0);
  });

  it('refuses an event for a different ref, or without an event', async () => {
    const org = await createOrgFixture(db);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId);
    await expect(
      transition(indexer(base), p.id, 'chainSettled', {
        event: eventFor(p, { ref: randomTxHash() }),
      }),
    ).rejects.toThrow(/ref_mismatch/);
    await expect(transition(indexer(base), p.id, 'chainSettled', {})).rejects.toThrow(
      /missing_event/,
    );
  });

  it('replaying the same event is an idempotent no-op: one ledger transaction, one settle event, parents unchanged', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
    const event = eventFor(p);
    await transition(indexer(base), p.id, 'chainSettled', { event });
    const jobsBefore = base.jobs.jobs.length;
    const replay = await transition(indexer(base), p.id, 'chainSettled', { event });
    expect(replay).toMatchObject({ noop: true, path: [], to: 'COMPLETED' });
    expect(await settledTxs(p.id)).toHaveLength(1);
    expect(
      await db.paymentEvent.count({ where: { paymentId: p.id, toStatus: 'SETTLED_ON_CHAIN' } }),
    ).toBe(1);
    expect(base.jobs.jobs.length).toBe(jobsBefore); // no second notification
    expect(
      decimalToBigInt(
        (await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidUnits,
      ),
    ).toBe(AMOUNT);
    expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(AMOUNT);
  });

  it('a DIFFERENT event for an already-completed payment is refused, not applied', async () => {
    const org = await createOrgFixture(db);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId);
    await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    await expect(
      transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p, { logIndex: 3 }) }),
    ).rejects.toThrow(InvalidTransitionError);
    expect(await settledTxs(p.id)).toHaveLength(1);
  });

  it('PARALLEL: two simultaneous chainSettled calls for the same payment produce exactly ONE ledger transaction', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
    const event = eventFor(p);
    const results = await Promise.all([
      transition(indexer(base), p.id, 'chainSettled', { event }),
      transition(indexer(base), p.id, 'chainSettled', { event }),
    ]);
    expect(results.filter((r) => !r.noop)).toHaveLength(1); // one applied it, the other found it done
    expect(results.filter((r) => r.noop)).toHaveLength(1);
    expect(await settledTxs(p.id)).toHaveLength(1);
    const entries = await db.ledgerEntry.count({ where: { transaction: { paymentId: p.id } } });
    expect(entries).toBe(5);
    expect(
      await db.paymentEvent.count({ where: { paymentId: p.id, toStatus: 'SETTLED_ON_CHAIN' } }),
    ).toBe(1);
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(decimalToBigInt(inv.paidUnits)).toBe(AMOUNT);
    expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(AMOUNT);
  });

  it('PARALLEL: settlements for two payments on the same invoice cannot lose an update (row lock on the invoice)', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT * 2n);
    const base = pub(org.orgId);
    const [a, b] = await Promise.all([
      newPayment(base, org.orgId, { invoiceId: invoice.id }),
      newPayment(base, org.orgId, { invoiceId: invoice.id }),
    ]);
    await Promise.all([
      transition(indexer(base), a.id, 'chainSettled', { event: eventFor(a) }),
      transition(indexer(base), b.id, 'chainSettled', { event: eventFor(b) }),
    ]);
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(decimalToBigInt(inv.paidUnits)).toBe(AMOUNT * 2n);
    expect(inv.status).toBe('PAID');
  });
});

describe.concurrent(
  'mismatchSeen: recorded, status unchanged. lateSettlement and settlementBlocked: UNDER_REVIEW',
  () => {
    it('a SMALLER amount is RECORDED but the payment stays AWAITING_FUNDING: nothing posted, invoice untouched, quote untouched', async () => {
      const org = await createOrgFixture(db);
      const invoice = await createInvoice(db, org.orgId, AMOUNT);
      const base = pub(org.orgId);
      const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
      const event = eventFor(p, { amount: AMOUNT - 1n });
      const diffs = [
        { field: 'amount' as const, expected: AMOUNT.toString(), actual: (AMOUNT - 1n).toString() },
      ];
      const r = await transition(indexer(base), p.id, 'mismatchSeen', { event, diffs });
      expect(r).toMatchObject({ from: 'AWAITING_FUNDING', to: 'AWAITING_FUNDING', noop: false });
      expect(r.payment).toMatchObject({ status: 'AWAITING_FUNDING', failureCode: null });
      expect(decimalToBigInt(r.payment.amountUnits)).toBe(AMOUNT);
      expect(await settledTxs(p.id)).toHaveLength(0);
      const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
      expect(inv.status).toBe('SENT');
      expect(decimalToBigInt(inv.paidUnits)).toBe(0n);
      const ev = await db.paymentEvent.findFirstOrThrow({
        where: { paymentId: p.id, reason: 'mismatch_seen' },
      });
      expect(ev).toMatchObject({
        fromStatus: 'AWAITING_FUNDING',
        toStatus: 'AWAITING_FUNDING',
        source: 'INDEXER',
      });
      expect(ev.data).toMatchObject({
        trigger: 'mismatchSeen',
        diffs,
        failureCode: 'settlement_mismatch',
      });
    });

    it('a LARGER amount is recorded the same way, and the payment can STILL be paid correctly afterwards', async () => {
      const org = await createOrgFixture(db);
      const base = pub(org.orgId);
      const p = await newPayment(base, org.orgId);
      await transition(indexer(base), p.id, 'mismatchSeen', {
        event: eventFor(p, { amount: AMOUNT + 1n }),
      });
      const settled = await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
      expect(settled).toMatchObject({ from: 'AWAITING_FUNDING', to: 'COMPLETED' });
      expect(await settledTxs(p.id)).toHaveLength(1);
    });

    it('works from SETTLING, and the unexpected_sender code is kept in the event', async () => {
      const org = await createOrgFixture(db);
      const base = pub(org.orgId);
      const p = await newPayment(base, org.orgId);
      await transition(base.ctx, p.id, 'reportTx', { txHash: randomTxHash(), ref: p.ref });
      const r = await transition(indexer(base), p.id, 'mismatchSeen', {
        event: eventFor(p),
        failureCode: 'unexpected_sender',
      });
      expect(r).toMatchObject({ from: 'SETTLING', to: 'SETTLING' });
      const ev = await db.paymentEvent.findFirstOrThrow({
        where: { paymentId: p.id, reason: 'mismatch_seen' },
      });
      expect(ev.data).toMatchObject({ failureCode: 'unexpected_sender' });
    });

    it('replaying the SAME mismatched event adds nothing (one mismatch_seen per event), a different event adds one', async () => {
      const org = await createOrgFixture(db);
      const base = pub(org.orgId);
      const p = await newPayment(base, org.orgId);
      const event = eventFor(p, { amount: 7n });
      await transition(indexer(base), p.id, 'mismatchSeen', { event });
      const jobs = base.jobs.jobs.length;
      const replay = await transition(indexer(base), p.id, 'mismatchSeen', { event });
      expect(replay).toMatchObject({ noop: true, path: [] });
      expect(base.jobs.jobs.length).toBe(jobs);
      await transition(indexer(base), p.id, 'mismatchSeen', { event: eventFor(p, { amount: 8n }) });
      expect(
        await db.paymentEvent.count({ where: { paymentId: p.id, reason: 'mismatch_seen' } }),
      ).toBe(2);
    });

    it('only the indexer can raise mismatchSeen / settlementBlocked, and neither works on a finished payment', async () => {
      const org = await createOrgFixture(db);
      const base = pub(org.orgId);
      const p = await newPayment(base, org.orgId);
      const event = eventFor(p, { amount: AMOUNT + 1n });
      for (const trigger of ['mismatchSeen', 'settlementBlocked'] as const) {
        for (const actor of [
          { kind: 'public' },
          { kind: 'system' },
          { kind: 'reconciler' },
        ] as Actor[]) {
          await expect(
            transition(as(base, actor), p.id, trigger, { event }),
            `${trigger} ${actor.kind}`,
          ).rejects.toThrow(InvalidTransitionError);
        }
      }
      await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
      for (const trigger of ['mismatchSeen', 'settlementBlocked'] as const) {
        await expect(transition(indexer(base), p.id, trigger, { event })).rejects.toThrow(
          InvalidTransitionError,
        ); // COMPLETED is final
      }
    });

    it('settlementBlocked (a MATCHING event that cannot be settled) → UNDER_REVIEW with its failure code, nothing posted', async () => {
      const org = await createOrgFixture(db);
      const base = pub(org.orgId);
      const p = await newPayment(base, org.orgId);
      const r = await transition(indexer(base), p.id, 'settlementBlocked', {
        event: eventFor(p),
        failureCode: 'internal_receiver_not_found',
      });
      expect(r).toMatchObject({ from: 'AWAITING_FUNDING', to: 'UNDER_REVIEW' });
      expect(r.payment.failureCode).toBe('internal_receiver_not_found');
      expect(await settledTxs(p.id)).toHaveLength(0);
    });

    it('LATE settlement for EXPIRED, FAILED and CANCELLED payments goes to UNDER_REVIEW (money moved: it must be seen)', async () => {
      const org = await createOrgFixture(db, { members: { owner: 'OWNER' } });
      const base = makeCtx(
        db,
        { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
        org.orgId,
      );

      const expired = await newPayment(base, org.orgId);
      base.clock.advance(31 * 60_000);
      await transition(as(base, { kind: 'system' }), expired.id, 'expire');

      const failed = await newPayment(base, org.orgId);
      await transition(base.ctx, failed.id, 'reportTx', { txHash: randomTxHash() });
      await transition(as(base, { kind: 'reconciler' }), failed.id, 'txFailed', {
        reason: 'tx_not_found',
      });

      const cancelled = await newPayment(base, org.orgId);
      await transition(base.ctx, cancelled.id, 'cancel');

      for (const [label, p] of [
        ['EXPIRED', expired],
        ['FAILED', failed],
        ['CANCELLED', cancelled],
      ] as const) {
        const r = await transition(indexer(base), p.id, 'lateSettlement', { event: eventFor(p) });
        expect(r.from, label).toBe(label);
        expect(r.to, label).toBe('UNDER_REVIEW');
        expect(r.payment.failureCode, label).toBe('late_settlement');
        expect(await settledTxs(p.id), label).toHaveLength(0);
      }
    });

    it('a payment that is not expired/failed/cancelled cannot take lateSettlement', async () => {
      const org = await createOrgFixture(db);
      const base = pub(org.orgId);
      const p = await newPayment(base, org.orgId);
      await expect(
        transition(indexer(base), p.id, 'lateSettlement', { event: eventFor(p) }),
      ).rejects.toThrow(InvalidTransitionError);
    });
  },
);

describe.concurrent('admin exits from UNDER_REVIEW', () => {
  let admin: string;
  beforeAll(async () => {
    admin = (
      await db.user.create({
        data: {
          email: `admin-${randomTxHash().slice(2, 12)}@tidewire.test`,
          name: 'Platform admin',
        },
      })
    ).id;
  });
  const adminCtx = (base: TestCtx) => as(base, { kind: 'admin', userId: admin });

  /** An invoice-backed IN payment already sent to review with a stored on-chain event of `amount`. */
  async function underReview(opts: {
    amount: bigint;
    invoiceTotal?: bigint;
    overrides?: Parameters<typeof eventFor>[1];
  }) {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, opts.invoiceTotal ?? AMOUNT);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
    const event = eventFor(p, {
      amount: opts.amount,
      fee: (opts.amount * 50n) / 10_000n,
      ...opts.overrides,
    });
    // The real path: the indexer applies the event (recorded, status unchanged), then the intent expires
    // with mismatches and no match, which sends it to review.
    const applied = await applyChainEvent(base.ctx, event);
    expect(applied.kind).toBe('mismatch_seen');
    base.clock.advance(31 * 60_000);
    const ended = await transition(as(base, { kind: 'system' }), p.id, 'expire');
    expect(ended.to).toBe('UNDER_REVIEW');
    const stored = await db.chainEvent.findFirstOrThrow({ where: { txHash: event.txHash } });
    return { org, invoice, base, p, event, stored };
  }

  it('adminAccept an UNDER-payment: books the on-chain amount, the invoice stays OPEN, an audit row names the admin', async () => {
    const under = AMOUNT - 100_000_000n;
    const x = await underReview({ amount: under });
    const r = await transition(adminCtx(x.base), x.p.id, 'adminAccept', {
      reason: 'customer paid short, agreed to waive',
    });
    expect(r).toMatchObject({
      from: 'UNDER_REVIEW',
      to: 'COMPLETED',
      path: ['SETTLED_ON_CHAIN', 'COMPLETED'],
    });
    expect(decimalToBigInt(r.payment.amountUnits)).toBe(under); // the on-chain value replaces the quote
    expect(r.payment.failureCode).toBeNull();
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: x.invoice.id } });
    expect(inv.status).toBe('SENT'); // still open: only the amount that arrived is recorded
    expect(decimalToBigInt(inv.paidUnits)).toBe(under);
    expect((await accountBalance(db, 'org:revenue_collected', x.org.orgId)).balance).toBe(under);
    const audit = await db.auditLog.findFirstOrThrow({
      where: { targetId: x.p.id, action: 'payment.adminAccept' },
    });
    expect(audit).toMatchObject({
      actorType: 'admin',
      actorUserId: admin,
      organizationId: x.org.orgId,
    });
    const ev = await db.paymentEvent.findFirstOrThrow({
      where: { paymentId: x.p.id, fromStatus: 'UNDER_REVIEW' },
    });
    expect(ev).toMatchObject({ source: 'ADMIN', reason: 'customer paid short, agreed to waive' });
    expect(ev.data).toMatchObject({ resolution: 'accept_as_settled' });
  });

  it('adminAccept an OVER-payment: the invoice becomes PAID and the excess is flagged for follow-up', async () => {
    const over = AMOUNT + 50_000_000n;
    const x = await underReview({ amount: over });
    await transition(adminCtx(x.base), x.p.id, 'adminAccept', {
      reason: 'customer overpaid, refund by hand',
    });
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: x.invoice.id } });
    expect(inv.status).toBe('PAID');
    expect(decimalToBigInt(inv.paidUnits)).toBe(over);
    const ev = await db.paymentEvent.findFirstOrThrow({
      where: { paymentId: x.p.id, toStatus: 'SETTLED_ON_CHAIN' },
    });
    expect(ev.data).toMatchObject({ overpaidUnits: '50000000', invoiceBecamePaid: true });
  });

  it('adminAccept a LATE settlement: the money is booked and the invoice is paid', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
    base.clock.advance(31 * 60_000);
    await transition(as(base, { kind: 'system' }), p.id, 'expire');
    const event = eventFor(p);
    await storeChainEvent(db, event);
    await transition(indexer(base), p.id, 'lateSettlement', { event });
    const r = await transition(adminCtx(base), p.id, 'adminAccept', {
      reason: 'payer sent it after the intent expired',
    });
    expect(r.to).toBe('COMPLETED');
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PAID');
  });

  it('a written reason of at least 3 characters is REQUIRED for both exits', async () => {
    const x = await underReview({ amount: AMOUNT - 1n });
    for (const reason of [undefined, '', '  ', 'ab']) {
      await expect(transition(adminCtx(x.base), x.p.id, 'adminAccept', { reason })).rejects.toThrow(
        /reason_required/,
      );
      await expect(
        transition(adminCtx(x.base), x.p.id, 'adminMarkFailed', { reason }),
      ).rejects.toThrow(/reason_required/);
    }
    expect((await db.payment.findUniqueOrThrow({ where: { id: x.p.id } })).status).toBe(
      'UNDER_REVIEW',
    );
  });

  it('only an admin can exit review: users, the indexer and the system cannot', async () => {
    const x = await underReview({ amount: AMOUNT - 1n });
    for (const actor of [
      { kind: 'indexer' },
      { kind: 'system' },
      { kind: 'public' },
      { kind: 'reconciler' },
    ] as Actor[]) {
      await expect(
        transition(as(x.base, actor), x.p.id, 'adminAccept', { reason: 'because' }),
        actor.kind,
      ).rejects.toThrow(InvalidTransitionError);
      await expect(
        transition(as(x.base, actor), x.p.id, 'adminMarkFailed', { reason: 'because' }),
        actor.kind,
      ).rejects.toThrow(InvalidTransitionError);
    }
    const owner = await createOrgFixture(db, { members: { owner: 'OWNER' } });
    const asUser = as(
      x.base,
      { kind: 'user', userId: owner.userIds.owner as string, role: 'OWNER' },
      x.org.orgId,
    );
    await expect(transition(asUser, x.p.id, 'adminAccept', { reason: 'because' })).rejects.toThrow(
      InvalidTransitionError,
    );
  });

  it('a wrong TOKEN or wrong RECEIVING WALLET cannot be accepted (the ledger would claim money that did not arrive)', async () => {
    const wrongToken = await underReview({ amount: AMOUNT, overrides: { token: randomAddress() } });
    await expect(
      transition(adminCtx(wrongToken.base), wrongToken.p.id, 'adminAccept', {
        reason: 'please accept',
      }),
    ).rejects.toThrow(/event_token_mismatch/);
    const wrongWallet = await underReview({ amount: AMOUNT, overrides: { to: randomAddress() } });
    await expect(
      transition(adminCtx(wrongWallet.base), wrongWallet.p.id, 'adminAccept', {
        reason: 'please accept',
      }),
    ).rejects.toThrow(/event_beneficiary_mismatch/);
    for (const x of [wrongToken, wrongWallet]) {
      expect((await db.payment.findUniqueOrThrow({ where: { id: x.p.id } })).status).toBe(
        'UNDER_REVIEW',
      );
      expect(await settledTxs(x.p.id)).toHaveLength(0);
      // ... but the admin CAN mark it failed.
      expect(
        (
          await transition(adminCtx(x.base), x.p.id, 'adminMarkFailed', {
            reason: 'wrong token, handled off-platform',
          })
        ).to,
      ).toBe('FAILED');
    }
  });

  it('with no stored ChainEvent, accept is refused (chain_event_not_found)', async () => {
    const org = await createOrgFixture(db);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId);
    // Sent to review directly (no ChainEvent row was ever stored for it).
    await transition(indexer(base), p.id, 'settlementBlocked', {
      event: eventFor(p, { amount: 1n }),
    });
    await expect(
      transition(adminCtx(base), p.id, 'adminAccept', { reason: 'nothing stored' }),
    ).rejects.toThrow(/chain_event_not_found/);
  });

  it('with TWO stored events for the ref (e.g. dust front-run + real payment) the admin must pick one by id', async () => {
    const org = await createOrgFixture(db);
    const base = pub(org.orgId);
    const p = await newPayment(base, org.orgId);
    const dustEvent = eventFor(p, { amount: 1n, fee: 0n });
    const realEvent = eventFor(p, { amount: AMOUNT - 5n, fee: 0n, blockNumber: 101n });
    await applyChainEvent(base.ctx, dustEvent);
    await applyChainEvent(base.ctx, realEvent);
    base.clock.advance(31 * 60_000);
    await transition(as(base, { kind: 'system' }), p.id, 'expire'); // mismatches, no match → UNDER_REVIEW
    const dust = await db.chainEvent.findFirstOrThrow({ where: { txHash: dustEvent.txHash } });
    const real = await db.chainEvent.findFirstOrThrow({ where: { txHash: realEvent.txHash } });
    await expect(
      transition(adminCtx(base), p.id, 'adminAccept', { reason: 'two candidates' }),
    ).rejects.toThrow(/chain_event_ambiguous/);
    const r = await transition(adminCtx(base), p.id, 'adminAccept', {
      reason: 'the real payment',
      chainEventId: real.id,
    });
    expect(r.to).toBe('COMPLETED');
    expect(decimalToBigInt(r.payment.amountUnits)).toBe(AMOUNT - 5n);
    expect(dust.id).not.toBe(real.id);
  });

  it('adminMarkFailed: → FAILED with the reason kept, nothing posted, parents untouched', async () => {
    const x = await underReview({ amount: AMOUNT - 1n });
    const r = await transition(adminCtx(x.base), x.p.id, 'adminMarkFailed', {
      reason: 'refunded outside Tidewire',
    });
    expect(r.to).toBe('FAILED');
    expect(r.payment).toMatchObject({
      failureCode: 'admin_marked_failed',
      failureMessage: 'refunded outside Tidewire',
    });
    expect(await settledTxs(x.p.id)).toHaveLength(0);
    expect((await db.invoice.findUniqueOrThrow({ where: { id: x.invoice.id } })).status).toBe(
      'SENT',
    );
    const audit = await db.auditLog.findFirstOrThrow({
      where: { targetId: x.p.id, action: 'payment.adminMarkFailed' },
    });
    expect(audit.actorUserId).toBe(admin);
  });

  it('after review is resolved the payment is final (a repeat accept is refused)', async () => {
    const x = await underReview({ amount: AMOUNT - 1n });
    await transition(adminCtx(x.base), x.p.id, 'adminAccept', { reason: 'accepted once' });
    await expect(
      transition(adminCtx(x.base), x.p.id, 'adminAccept', { reason: 'accepted twice' }),
    ).rejects.toThrow(InvalidTransitionError);
    expect(await settledTxs(x.p.id)).toHaveLength(1);
  });
});

describe.concurrent('fiat delivery (H2 path; present in the table, never produced in H0)', () => {
  it('a BANK_TRANSFER payout stops at SETTLED_ON_CHAIN: a chain event NEVER completes it, even for the system actor', async () => {
    const org = await createOrgFixture(db);
    const base = makeCtx(db, { kind: 'system' }, org.orgId);
    const p = await newPayment(base, org.orgId, {
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'AWAITING_FUNDING',
      payoutMethod: 'BANK_TRANSFER',
      amountUnits: 10_000_000n,
      feeBps: 0,
    });
    const r = await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
    expect(r).toMatchObject({ to: 'SETTLED_ON_CHAIN', path: ['SETTLED_ON_CHAIN'] });
    expect(r.payment.completedAt).toBeNull();
    await expect(transition(base.ctx, p.id, 'complete')).rejects.toThrow(/not_wallet_delivery/);
  });

  it('provider path: SETTLED_ON_CHAIN → PAYOUT_PROCESSING → COMPLETED, or → FAILED; only the provider can drive it', async () => {
    const org = await createOrgFixture(db);
    const base = makeCtx(db, { kind: 'system' }, org.orgId);
    const make = async () => {
      const p = await newPayment(base, org.orgId, {
        direction: 'OUT',
        kind: 'PAYOUT',
        initialStatus: 'AWAITING_FUNDING',
        payoutMethod: 'MOBILE_MONEY',
        amountUnits: 10_000_000n,
        feeBps: 0,
      });
      await transition(indexer(base), p.id, 'chainSettled', { event: eventFor(p) });
      return p;
    };
    const provider = as(base, { kind: 'provider' });
    const ok = await make();
    await expect(transition(base.ctx, ok.id, 'providerInitiated')).rejects.toThrow(
      InvalidTransitionError,
    );
    expect((await transition(provider, ok.id, 'providerInitiated')).to).toBe('PAYOUT_PROCESSING');
    const done = await transition(provider, ok.id, 'providerCompleted');
    expect(done.to).toBe('COMPLETED');
    expect(done.payment.completedAt).not.toBeNull();

    const bad = await make();
    await transition(provider, bad.id, 'providerInitiated');
    const failed = await transition(provider, bad.id, 'providerFailed');
    expect(failed.payment).toMatchObject({ status: 'FAILED', failureCode: 'provider_failed' });
  });
});

describe('decimal sanity', () => {
  it('bigIntToDecimal round-trips the amounts used in these tests', () => {
    for (const n of [AMOUNT, FEE, AMOUNT * 2n]) expect(decimalToBigInt(bigIntToDecimal(n))).toBe(n);
  });
});
