import type { PrismaClient } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChainPort, Ctx } from '../context';
import { advanceCursor, readCursor } from '../indexer/cursor';
import { applyChainEvent } from '../payments/apply-event';
import { transition } from '../payments/state-machine';
import type { BatchSettledEvent } from '../payments/types';
import {
  createInvoice,
  createLink,
  createOrgFixture,
  eventFor,
  makeCtx,
  newPayment,
  randomAddress,
  randomTxHash,
} from '../testing';
import type { OrgFixture, TestCtx } from '../testing';
import { expireDueIntents } from './expire';
import { deleteOldIdempotencyKeys, expireDueLinks, markOverdueInvoices } from './maintenance';
import {
  findPaymentsToReconcile,
  NOT_FOUND_AFTER_MS,
  reconcilePayment,
  RECONCILE_AFTER_MS,
} from './reconcile';

let db: PrismaClient;
let org: OrgFixture;
beforeAll(async () => {
  db = createTestDb();
  org = await createOrgFixture(db);
});
afterAll(async () => {
  await db.$disconnect();
});

const MINUTE = 60_000;
const receipts = new Map<string, { status: 'success' | 'reverted'; blockNumber: bigint }>();
const chain: ChainPort = {
  getBlockNumber: async () => 100n,
  getTransactionReceipt: async (hash) => receipts.get(hash.toLowerCase()) ?? null,
};

const userActor = () =>
  ({
    kind: 'user',
    userId: org.userIds.owner as string,
    role: 'OWNER',
    emailVerified: true,
  }) as const;
const base = (): TestCtx => makeCtx(db, userActor(), org.orgId);
const withChain = (t: TestCtx): Ctx => ({ ...t.ctx, chain });

/** An OUT payout that was reported (SETTLING) at the context clock's current time. */
async function settlingPayout(t: TestCtx, txHash = randomTxHash()) {
  const p = await newPayment(t, org.orgId, {
    direction: 'OUT',
    kind: 'PAYOUT',
    initialStatus: 'AWAITING_FUNDING',
    feeBps: 0,
    amountUnits: 10_000_000n,
  });
  await transition(t.ctx, p.id, 'reportTx', { txHash });
  return { id: p.id, ref: p.ref, txHash };
}
const status = async (id: string) => (await db.payment.findUniqueOrThrow({ where: { id } })).status;

describe('reconcile-payment', () => {
  it('a reverted transaction fails the payment (FAILED, reason reverted) through the state machine', async () => {
    const t = base();
    const p = await settlingPayout(t);
    receipts.set(p.txHash, { status: 'reverted', blockNumber: 5n });
    expect(await reconcilePayment(withChain(t), p.id)).toBe('failed_reverted');
    expect(await status(p.id)).toBe('FAILED');
    const last = await db.paymentEvent.findFirstOrThrow({
      where: { paymentId: p.id },
      orderBy: { createdAt: 'desc' },
    });
    expect(last).toMatchObject({
      fromStatus: 'SETTLING',
      toStatus: 'FAILED',
      source: 'RECONCILER',
    });
  });

  it('no receipt yet is "pending"; after 30 minutes the transaction is given up on (tx_not_found)', async () => {
    const t = base();
    const p = await settlingPayout(t);
    expect(await reconcilePayment(withChain(t), p.id)).toBe('pending');
    t.clock.advance(NOT_FOUND_AFTER_MS - MINUTE);
    expect(await reconcilePayment(withChain(t), p.id)).toBe('pending');
    t.clock.advance(MINUTE);
    expect(await reconcilePayment(withChain(t), p.id)).toBe('failed_not_found');
    expect(await status(p.id)).toBe('FAILED');
  });

  it('a successful receipt leaves the payment to the INDEXER (never completes it)', async () => {
    const t = base();
    const p = await settlingPayout(t);
    receipts.set(p.txHash, { status: 'success', blockNumber: 7n });
    expect(await reconcilePayment(withChain(t), p.id)).toBe('awaiting_indexer');
    expect(await status(p.id)).toBe('SETTLING');
  });

  it('a successful transaction that produced no router event for this payment is dropped after 30 minutes', async () => {
    const t = base();
    const p = await settlingPayout(t);
    receipts.set(p.txHash, { status: 'success', blockNumber: 7n });
    t.clock.advance(NOT_FOUND_AFTER_MS + MINUTE);
    expect(await reconcilePayment(withChain(t), p.id)).toBe('failed_not_found');
  });

  it('...but not when the router event for its ref WAS seen (the indexer has it, even if it held it for review)', async () => {
    const t = base();
    const p = await settlingPayout(t);
    receipts.set(p.txHash, { status: 'success', blockNumber: 7n });
    const full = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
    await applyChainEvent(t.ctx, eventFor(full, { amount: 1n, from: randomAddress() })); // a mismatch: recorded
    t.clock.advance(NOT_FOUND_AFTER_MS + MINUTE);
    expect(await reconcilePayment(withChain(t), p.id)).toBe('awaiting_indexer');
  });

  it('reverted AFTER a mismatched transfer was seen goes to UNDER_REVIEW, not FAILED', async () => {
    const t = base();
    const p = await settlingPayout(t);
    const full = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
    await applyChainEvent(t.ctx, eventFor(full, { amount: 3n }));
    receipts.set(p.txHash, { status: 'reverted', blockNumber: 9n });
    expect(await reconcilePayment(withChain(t), p.id)).toBe('under_review');
    expect(await status(p.id)).toBe('UNDER_REVIEW');
  });

  it('a payment that is not SETTLING (or has moved on) is skipped', async () => {
    const t = base();
    const p = await settlingPayout(t);
    const full = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
    await applyChainEvent(
      t.ctx,
      eventFor(full, {
        from:
          (await db.wallet.findFirst({ where: { organizationId: org.orgId } }))?.address ??
          randomAddress(),
      }),
    );
    receipts.set(p.txHash, { status: 'reverted', blockNumber: 9n });
    // Whatever the indexer did to it, the reconciler never overrides a payment that is no longer SETTLING.
    const now = await status(p.id);
    if (now !== 'SETTLING') expect(await reconcilePayment(withChain(t), p.id)).toBe('skipped');
    expect(await reconcilePayment(withChain(t), 'does-not-exist')).toBe('skipped');
  });

  it('findPaymentsToReconcile lists SETTLING payments reported at least a minute ago, oldest first', async () => {
    const t = base();
    const old = await settlingPayout(t);
    t.clock.advance(RECONCILE_AFTER_MS + 1_000);
    const fresh = await settlingPayout(t);
    const ids = await findPaymentsToReconcile(
      db,
      t.clock.now(),
      RECONCILE_AFTER_MS,
      100,
      org.orgId,
    );
    expect(ids).toContain(old.id);
    expect(ids).not.toContain(fresh.id);
    t.clock.advance(RECONCILE_AFTER_MS);
    expect(
      await findPaymentsToReconcile(db, t.clock.now(), RECONCILE_AFTER_MS, 100, org.orgId),
    ).toContain(fresh.id);
  });
});

describe('expire-intents', () => {
  const intent = (t: TestCtx) =>
    newPayment(t, org.orgId, {
      direction: 'OUT',
      kind: 'PAYOUT',
      initialStatus: 'AWAITING_FUNDING',
      feeBps: 0,
    });

  it('expires an AWAITING_FUNDING payment past its expiry, and leaves the others alone', async () => {
    const t = base();
    const due = await intent(t);
    t.clock.advance(25 * 3_600_000); // OUT intents live 24 hours
    const young = await intent(t);
    const settling = await settlingPayout(t);
    const result = await expireDueIntents(t.ctx, { organizationId: org.orgId });
    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect(await status(due.id)).toBe('EXPIRED');
    expect(await status(young.id)).toBe('AWAITING_FUNDING');
    expect(await status(settling.id)).toBe('SETTLING');
    // Running it again changes nothing.
    expect((await expireDueIntents(t.ctx, { organizationId: org.orgId })).expired).toBe(0);
  });

  it('routes a payment that saw only mismatched money to UNDER_REVIEW instead of EXPIRED', async () => {
    const t = base();
    const p = await intent(t);
    await applyChainEvent(t.ctx, eventFor(p, { amount: 1n }));
    t.clock.advance(25 * 3_600_000);
    const result = await expireDueIntents(t.ctx, { organizationId: org.orgId });
    expect(result.underReview).toBeGreaterThanOrEqual(1);
    expect(await status(p.id)).toBe('UNDER_REVIEW');
  });
});

describe('expire-links, invoice-overdue, idempotency-gc', () => {
  it('expires ACTIVE links past their expiry only', async () => {
    const past = await createLink(db, org.orgId, 1_000_000n);
    const future = await createLink(db, org.orgId, 1_000_000n);
    const now = new Date();
    await db.paymentLink.update({
      where: { id: past.id },
      data: { expiresAt: new Date(now.getTime() - 1000) },
    });
    await db.paymentLink.update({
      where: { id: future.id },
      data: { expiresAt: new Date(now.getTime() + 3_600_000) },
    });
    expect(await expireDueLinks(db, now, org.orgId)).toBeGreaterThanOrEqual(1);
    expect((await db.paymentLink.findUniqueOrThrow({ where: { id: past.id } })).status).toBe(
      'EXPIRED',
    );
    expect((await db.paymentLink.findUniqueOrThrow({ where: { id: future.id } })).status).toBe(
      'ACTIVE',
    );
  });

  it('marks SENT and VIEWED invoices past due as OVERDUE, never a DRAFT or a PAID one', async () => {
    const o = await createOrgFixture(db);
    const sent = await createInvoice(db, o.orgId, 5_000_000n, 'SENT');
    const draft = await createInvoice(db, o.orgId, 5_000_000n, 'DRAFT');
    const paid = await db.invoice.update({
      where: { id: (await createInvoice(db, o.orgId, 5_000_000n, 'SENT')).id },
      data: { status: 'PAID' },
    });
    const afterDue = new Date(sent.dueDate.getTime() + 24 * 3_600_000);
    expect(await markOverdueInvoices(db, new Date(sent.dueDate.getTime() - 1000), o.orgId)).toBe(0);
    expect(await markOverdueInvoices(db, afterDue, o.orgId)).toBeGreaterThanOrEqual(1);
    expect((await db.invoice.findUniqueOrThrow({ where: { id: sent.id } })).status).toBe('OVERDUE');
    expect((await db.invoice.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe('DRAFT');
    expect((await db.invoice.findUniqueOrThrow({ where: { id: paid.id } })).status).toBe('PAID');
  });

  it('deletes Idempotency-Key records older than 7 days and keeps newer ones', async () => {
    const now = new Date();
    const old = await db.idempotencyKey.create({
      data: {
        scope: `gc:${uid()}`,
        key: uid(),
        requestHash: 'x',
        createdAt: new Date(now.getTime() - 8 * 24 * 3_600_000),
      },
    });
    const fresh = await db.idempotencyKey.create({
      data: {
        scope: `gc:${uid()}`,
        key: uid(),
        requestHash: 'x',
        createdAt: new Date(now.getTime() - 6 * 24 * 3_600_000),
      },
    });
    expect(await deleteOldIdempotencyKeys(db, now)).toBeGreaterThanOrEqual(1);
    expect(await db.idempotencyKey.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await db.idempotencyKey.findUnique({ where: { id: fresh.id } })).not.toBeNull();
  });
});

describe('BatchSettled and the cursor', () => {
  const batchEvent = (over: Partial<BatchSettledEvent> = {}): BatchSettledEvent => ({
    chainId: 31337,
    contract: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
    eventName: 'BatchSettled',
    txHash: randomTxHash(),
    logIndex: 3,
    blockNumber: 50n,
    blockTime: new Date('2026-11-25T10:00:00Z'),
    ref: randomTxHash(),
    from: randomAddress(),
    token: randomAddress(),
    amount: 250_000_000n,
    fee: 0n,
    count: 25,
    ...over,
  });

  it('applyChainEvent stores a BatchSettled event, marks it processed, and a replay adds nothing', async () => {
    const e = batchEvent();
    const first = await applyChainEvent(makeCtx(db, { kind: 'indexer' }).ctx, e);
    expect(first).toEqual({ kind: 'batch_recorded', known: false });
    await applyChainEvent(makeCtx(db, { kind: 'indexer' }).ctx, e);
    const rows = await db.chainEvent.findMany({ where: { txHash: e.txHash } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      eventName: 'BatchSettled',
      ref: e.ref,
      args: { sender: e.from, totalAmount: '250000000', totalFee: '0', count: '25' },
      error: 'unknown_batch',
    });
    expect(rows[0]?.processedAt).not.toBeNull();
  });

  it('the cursor only moves forward', async () => {
    const contract = randomAddress();
    expect(await readCursor(db, 31337, contract)).toBeNull();
    await advanceCursor(db, { chainId: 31337, contract, lastBlock: 10n });
    await advanceCursor(db, { chainId: 31337, contract, lastBlock: 7n }); // an older value is ignored
    expect(await readCursor(db, 31337, contract)).toBe(10n);
    await advanceCursor(db, {
      chainId: 31337,
      contract: contract.toUpperCase().replace('0X', '0x'),
      lastBlock: 12n,
    });
    expect(await readCursor(db, 31337, contract)).toBe(12n); // the contract is compared case-insensitively
  });
});
