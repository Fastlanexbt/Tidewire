import type { Batch, Payment } from '@tidewire/db';
import { reconcilePayment } from '../jobs/reconcile';
import { refreshBatchStatus } from '../batches/service';
import { applyBlockEvents } from '../payments/apply-block';
import type { RouterEvent } from '../payments/types';
import { syncCtx } from './ctx';
import { decodeRouterLog } from './decode';
import type { SyncDeps } from './run';

/**
 * THE FAST CONFIRMATION (CLAUDE.md rule 4, amended 29 Nov 2026): the one other way, besides the indexer's poll, that a
 * router event can settle a payment. A person who just sent a transaction should not wait for the next sync, so the web app
 * asks the SERVER to look at that transaction now. The server trusts nothing from the browser except the hash:
 *
 *   1. it reads the receipt from the chain itself (no receipt: still "pending"; reverted: the reconciler fails the payment);
 *   2. it waits for the SAME depth the indexer waits for (`head - block >= CONFIRMATIONS`); before that it only reports
 *      how far along it is ("1/3");
 *   3. it reads the router's own logs for that block, keeps the ones of THIS transaction, decodes them with the indexer's
 *      decoder, and applies them with `applyBlockEvents` (the indexer's entry point: `applyChainEvent` and the state machine);
 *   4. no router event in the transaction means nothing is applied (the reconciler fails such a payment after 30 minutes).
 *
 * Applying an event twice is a no-op (`ChainEvent` is unique per transaction and log index, and the state machine ignores a
 * settled payment), so a fast confirmation and the indexer can meet in any order without double counting.
 */

export type TxProgress =
  /** No receipt yet: the transaction is not mined (or the RPC has not seen it). */
  | { state: 'pending' }
  /** Mined, `confirmations` blocks deep, `required` needed. Nothing is applied yet. */
  | { state: 'confirming'; confirmations: number; required: number }
  /** Deep enough: the router events of the transaction were applied (or had been already). */
  | { state: 'applied'; events: number }
  | { state: 'reverted' }
  /** Mined and deep enough, but the transaction emitted no router event. */
  | { state: 'no_router_event' };

const lower = (s: string) => s.toLowerCase();

/** Reads one transaction and, once it is `confirmations` blocks deep, applies its router events. Idempotent. */
export async function confirmTxFromChain(deps: SyncDeps, txHash: string): Promise<TxProgress> {
  const { chainPort, chain } = deps;
  const receipt = await chainPort.getTransactionReceipt(txHash);
  if (receipt === null) return { state: 'pending' };
  if (receipt.status === 'reverted') return { state: 'reverted' };

  const head = await chainPort.getBlockNumber();
  const depth = head > receipt.blockNumber ? head - receipt.blockNumber : 0n;
  const required = deps.confirmations;
  if (depth < BigInt(required)) {
    return { state: 'confirming', confirmations: Number(depth), required };
  }

  const router = deps.routers[0];
  if (!router) return { state: 'no_router_event' };
  const logs = (await chain.getRouterLogs(router.address, receipt.blockNumber, receipt.blockNumber))
    .filter((l) => l.transactionHash !== null && lower(l.transactionHash) === lower(txHash))
    .sort((a, b) => (a.logIndex ?? 0) - (b.logIndex ?? 0));
  const blockTime = await chain.getBlockTime(receipt.blockNumber);
  const events: RouterEvent[] = [];
  for (const log of logs) {
    const event = decodeRouterLog(log, {
      chainId: deps.chainId,
      contract: router.address,
      blockTime,
    });
    if (event) events.push(event);
  }
  if (events.length === 0) return { state: 'no_router_event' };

  const ctx = syncCtx(deps);
  // One database transaction, like the indexer's block: a batch's lines and its BatchSettled commit together.
  await deps.db.$transaction(
    async (tx) => {
      await applyBlockEvents({ ...ctx, db: tx }, events);
    },
    { maxWait: 10_000, timeout: Math.min(120_000 + events.length * 15_000, 1_800_000) },
  );
  return { state: 'applied', events: events.length };
}

export type PaymentConfirmation =
  | { progress: { state: 'not_sent' }; payment: Payment }
  /** The payment is no longer waiting for a transaction (completed, failed, expired, ...): read `payment.status`. */
  | { progress: { state: 'settled' }; payment: Payment }
  | { progress: TxProgress; payment: Payment };

/**
 * The caller has ALREADY authorized the request for this payment (an organization member, or a payer who knows the payment
 * id and its reference). Looks at the payment's reported transaction and moves it as far as the chain allows.
 */
export async function confirmPaymentFromChain(
  deps: SyncDeps,
  paymentId: string,
): Promise<PaymentConfirmation> {
  const payment = await deps.db.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (payment.txHash === null) return { progress: { state: 'not_sent' }, payment };
  if (payment.status !== 'SETTLING') return { progress: { state: 'settled' }, payment };

  const progress = await confirmTxFromChain(deps, payment.txHash);
  if (progress.state === 'reverted') await reconcilePayment(syncCtx(deps), payment.id);
  if (progress.state === 'applied' || progress.state === 'reverted') {
    return {
      progress,
      payment: await deps.db.payment.findUniqueOrThrow({ where: { id: paymentId } }),
    };
  }
  return { progress, payment };
}

export type BatchConfirmation = {
  progress: TxProgress | { state: 'not_sent' } | { state: 'settled' };
  batch: Batch;
};

/** The same for a batch: its one transaction settles every line (and the batch itself, from BatchSettled). */
export async function confirmBatchFromChain(
  deps: SyncDeps,
  batchId: string,
): Promise<BatchConfirmation> {
  const batch = await deps.db.batch.findUniqueOrThrow({ where: { id: batchId } });
  if (batch.txHash === null) return { progress: { state: 'not_sent' }, batch };
  if (batch.status !== 'SETTLING') return { progress: { state: 'settled' }, batch };

  const progress = await confirmTxFromChain(deps, batch.txHash);
  if (progress.state === 'reverted') {
    const ctx = syncCtx(deps);
    const lines = await deps.db.payment.findMany({
      where: { batchId, status: 'SETTLING' },
      select: { id: true },
    });
    for (const line of lines) await reconcilePayment(ctx, line.id);
    await refreshBatchStatus(deps.db, batchId);
  }
  if (progress.state === 'applied' || progress.state === 'reverted') {
    return { progress, batch: await deps.db.batch.findUniqueOrThrow({ where: { id: batchId } }) };
  }
  return { progress, batch };
}
