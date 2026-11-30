import type { PrismaClient } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChainPort } from '../context';
import {
  createInvoice,
  createOrgFixture,
  eventFor,
  makeCtx,
  newPayment,
  randomAddress,
  randomTxHash,
} from '../testing';
import { applyChainEvent } from '../payments/apply-event';
import { transition } from '../payments/state-machine';
import type { SettlementEvent } from '../payments/types';
import { confirmPaymentFromChain, confirmTxFromChain } from './confirm';
import type { RawRouterLog } from './decode';
import type { IndexerChain } from './indexer';
import type { SyncDeps } from './run';

/**
 * The fast confirmation on the TEST database with a fake chain: it waits for the same depth as the indexer, applies only
 * the router events of the reported transaction through the indexer's own entry point, and is idempotent with the indexer
 * (nothing is counted twice, whichever comes first or if they race).
 */

const ROUTER = `0x${'22'.repeat(20)}`;
const BLOCK = 500n;

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

interface ChainState {
  head: bigint;
  receipt: 'none' | 'success' | 'reverted';
  logs: RawRouterLog[];
}

function depsFor(state: ChainState): SyncDeps {
  const chain: IndexerChain = {
    getBlockNumber: async () => state.head,
    getRouterLogs: async () => state.logs,
    getBlockTime: async () => new Date('2026-11-29T12:00:00.000Z'),
  };
  const chainPort: ChainPort = {
    getBlockNumber: async () => state.head,
    getTransactionReceipt: async () =>
      state.receipt === 'none' ? null : { status: state.receipt, blockNumber: BLOCK },
  };
  return {
    db,
    chainId: 31337,
    routers: [{ address: ROUTER, startBlock: 1n }],
    chain,
    chainPort,
    confirmations: 3,
    maxRange: 2000,
  };
}

/** The log the router would have emitted for an IN payment event (what viem decodes from the chain). */
const logFor = (e: SettlementEvent, txHash = e.txHash, logIndex = e.logIndex): RawRouterLog => ({
  eventName: 'PaymentSettled',
  args: { ref: e.ref, payer: e.from, merchant: e.to, token: e.token, amount: e.amount, fee: e.fee },
  transactionHash: txHash,
  logIndex,
  blockNumber: BLOCK,
});

/** An invoice payment the payer's browser reported (SETTLING) with `txHash`. */
async function settlingPayment() {
  const org = await createOrgFixture(db);
  const invoice = await createInvoice(db, org.orgId, 1_250_500_000n);
  const base = makeCtx(db, { kind: 'public' }, org.orgId);
  const payment = await newPayment(base, org.orgId, { invoiceId: invoice.id });
  const txHash = randomTxHash();
  await transition(base.ctx, payment.id, 'reportTx', { txHash, ref: payment.ref });
  const event = eventFor(payment, { txHash, blockNumber: BLOCK, contract: ROUTER });
  return { org, payment, txHash, event };
}

const statusOf = async (id: string) =>
  (await db.payment.findUniqueOrThrow({ where: { id } })).status;
const ledgerTxs = (paymentId: string) => db.ledgerTransaction.count({ where: { paymentId } });
const chainEvents = (txHash: string) => db.chainEvent.count({ where: { txHash } });

describe('the fast confirmation', () => {
  it('no receipt yet: pending, nothing changes', async () => {
    const { payment, txHash } = await settlingPayment();
    const deps = depsFor({ head: BLOCK + 10n, receipt: 'none', logs: [] });
    expect((await confirmPaymentFromChain(deps, payment.id)).progress).toEqual({
      state: 'pending',
    });
    expect(await statusOf(payment.id)).toBe('SETTLING');
    expect(await chainEvents(txHash)).toBe(0);
  });

  it('mined but not deep enough: reports 0/3, 1/3, 2/3 and applies NOTHING (never earlier than the indexer)', async () => {
    const { payment, txHash, event } = await settlingPayment();
    for (const depth of [0n, 1n, 2n]) {
      const deps = depsFor({ head: BLOCK + depth, receipt: 'success', logs: [logFor(event)] });
      const answer = await confirmPaymentFromChain(deps, payment.id);
      expect(answer.progress).toEqual({
        state: 'confirming',
        confirmations: Number(depth),
        required: 3,
      });
      expect(answer.payment.status).toBe('SETTLING');
    }
    expect(await chainEvents(txHash)).toBe(0);
    expect(await ledgerTxs(payment.id)).toBe(0);
  });

  it("3 blocks deep: applies the router event through the indexer's entry point, and the payment completes once", async () => {
    const { payment, txHash, event } = await settlingPayment();
    const deps = depsFor({ head: BLOCK + 3n, receipt: 'success', logs: [logFor(event)] });
    const answer = await confirmPaymentFromChain(deps, payment.id);
    expect(answer.progress).toEqual({ state: 'applied', events: 1 });
    expect(answer.payment.status).toBe('COMPLETED');
    expect(answer.payment.txHash).toBe(txHash);
    expect(await ledgerTxs(payment.id)).toBe(1);
    const row = await db.chainEvent.findFirstOrThrow({ where: { txHash } });
    expect(row.processedAt).not.toBeNull();
    // The payment event says the INDEXER actor did it: the confirmation has no authority of its own.
    const done = await db.paymentEvent.findMany({
      where: { paymentId: payment.id, toStatus: 'SETTLED_ON_CHAIN' },
    });
    expect(done.map((e) => e.source)).toEqual(['INDEXER']);
  });

  it('asking again changes nothing: no second ledger entry, no second chain event', async () => {
    const { payment, txHash, event } = await settlingPayment();
    const deps = depsFor({ head: BLOCK + 5n, receipt: 'success', logs: [logFor(event)] });
    await confirmPaymentFromChain(deps, payment.id);
    expect((await confirmPaymentFromChain(deps, payment.id)).progress).toEqual({
      state: 'settled',
    });
    // Even calling the transaction-level function again (a second browser tab) is a no-op for the books.
    expect(await confirmTxFromChain(deps, txHash)).toEqual({ state: 'applied', events: 1 });
    expect(await ledgerTxs(payment.id)).toBe(1);
    expect(await chainEvents(txHash)).toBe(1);
    expect(await statusOf(payment.id)).toBe('COMPLETED');
  });

  it('the indexer got there first: the fast confirmation finds the payment settled and adds nothing', async () => {
    const { org, payment, txHash, event } = await settlingPayment();
    await applyChainEvent(makeCtx(db, { kind: 'system' }, org.orgId).ctx, event);
    const deps = depsFor({ head: BLOCK + 3n, receipt: 'success', logs: [logFor(event)] });
    expect((await confirmPaymentFromChain(deps, payment.id)).progress).toEqual({
      state: 'settled',
    });
    expect(await confirmTxFromChain(deps, txHash)).toEqual({ state: 'applied', events: 1 });
    expect(await ledgerTxs(payment.id)).toBe(1);
    expect(await chainEvents(txHash)).toBe(1);
  });

  it('racing the indexer: both apply the same event at once and the books still show one payment', async () => {
    const { org, payment, txHash, event } = await settlingPayment();
    const deps = depsFor({ head: BLOCK + 3n, receipt: 'success', logs: [logFor(event)] });
    const indexer = makeCtx(db, { kind: 'system' }, org.orgId).ctx;
    const results = await Promise.allSettled([
      confirmTxFromChain(deps, txHash),
      applyChainEvent(indexer, event),
      confirmTxFromChain(deps, txHash),
    ]);
    // A loser may be told to retry (a database conflict); what must never happen is a double count.
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    await confirmTxFromChain(deps, txHash); // the retry a browser would make
    expect(await statusOf(payment.id)).toBe('COMPLETED');
    expect(await ledgerTxs(payment.id)).toBe(1);
    expect(await chainEvents(txHash)).toBe(1);
  });

  it('a reverted receipt fails the payment with the reason "reverted" (through the reconciler)', async () => {
    const { payment } = await settlingPayment();
    const deps = depsFor({ head: BLOCK + 9n, receipt: 'reverted', logs: [] });
    const answer = await confirmPaymentFromChain(deps, payment.id);
    expect(answer.progress).toEqual({ state: 'reverted' });
    expect(answer.payment.status).toBe('FAILED');
    expect(answer.payment.failureCode).toBe('reverted');
    expect(await ledgerTxs(payment.id)).toBe(0);
  });

  it('a transaction with no router event applies nothing (the reconciler fails it after 30 minutes)', async () => {
    const { payment, txHash } = await settlingPayment();
    const deps = depsFor({ head: BLOCK + 9n, receipt: 'success', logs: [] });
    expect((await confirmPaymentFromChain(deps, payment.id)).progress).toEqual({
      state: 'no_router_event',
    });
    expect(await statusOf(payment.id)).toBe('SETTLING');
    expect(await chainEvents(txHash)).toBe(0);
  });

  it('router events of OTHER transactions in the same block are ignored', async () => {
    const { payment, txHash, event } = await settlingPayment();
    const stranger = logFor(event, randomTxHash(), 3);
    const deps = depsFor({ head: BLOCK + 9n, receipt: 'success', logs: [stranger] });
    expect((await confirmPaymentFromChain(deps, payment.id)).progress).toEqual({
      state: 'no_router_event',
    });
    expect(await statusOf(payment.id)).toBe('SETTLING');
    expect(await chainEvents(txHash)).toBe(0);
  });

  it('an event that does not match the payment is recorded like the indexer records it, and the payment does NOT complete', async () => {
    const { payment, txHash } = await settlingPayment();
    const wrong = eventFor(payment, {
      txHash,
      blockNumber: BLOCK,
      contract: ROUTER,
      amount: 1n,
      fee: 0n,
    });
    const deps = depsFor({ head: BLOCK + 9n, receipt: 'success', logs: [logFor(wrong)] });
    const answer = await confirmPaymentFromChain(deps, payment.id);
    expect(answer.progress).toEqual({ state: 'applied', events: 1 });
    expect(answer.payment.status).toBe('SETTLING');
    expect(await ledgerTxs(payment.id)).toBe(0);
  });

  it('a payment nobody reported a transaction for is "not_sent"; a finished one is "settled"', async () => {
    const org = await createOrgFixture(db);
    const base = makeCtx(db, { kind: 'public' }, org.orgId);
    const fresh = await newPayment(base, org.orgId);
    const deps = depsFor({ head: BLOCK + 9n, receipt: 'success', logs: [] });
    expect((await confirmPaymentFromChain(deps, fresh.id)).progress).toEqual({ state: 'not_sent' });
    expect(await statusOf(fresh.id)).toBe('AWAITING_FUNDING');
    void randomAddress;
  });
});
