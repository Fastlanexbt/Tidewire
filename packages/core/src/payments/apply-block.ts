import type { ChainEvent, Payment } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { postOutSettlementsBulk } from '../ledger/bulk';
import { runInTransaction } from './tx';
import type { Ctx } from '../context';
import { applyChainEvent } from './apply-event';
import type { ApplyEventResult } from './apply-event';
import { chainEventData } from './chain-event';
import { evaluateSettlement } from './matching';
import { bulkSettleBatchLines } from './state-machine';
import type { RouterEvent, SettlementEvent } from './types';

/**
 * Applies the router events of ONE block (the indexer calls this inside the block's database transaction). Events are
 * applied exactly as `applyChainEvent` does, one at a time, EXCEPT the lines of a batch: a batch is up to 200
 * `PayoutSettled` events in one block, and settling each one separately costs about a dozen queries, which over a hosted
 * database is minutes. For those lines the clean, common case is done with set-based statements (chain events, ledger,
 * payment updates, payment events), with the same rules:
 *
 *   - Only a line that is a CLEAN exact match takes the fast path: a BATCH_PAYOUT payment still AWAITING_FUNDING or
 *     SETTLING, no mismatch (token, recipient, amount) and the sender a verified wallet of the organization, whose event
 *     has not been stored before and whose ref is not repeated in the block.
 *   - Everything else (a mismatch, an unknown ref, a late or already-finished payment, a repeated ref, a replay of an
 *     event that was stored before) goes through `applyChainEvent` one at a time, with all its rules, afterwards.
 *   - A line already settled by the very same event (a replay of the block) is recognised in bulk and changes nothing.
 *
 * A bulk write that finds a line changed by someone else throws, which rolls the whole block back and retries it.
 */

/** Fewer lines than this are not worth the bulk bookkeeping. */
export const BULK_MIN_LINES = 3;

export interface ApplyBlockOptions {
  /** Default true. False applies every event one at a time (used to measure the difference). */
  bulkBatchLines?: boolean;
}

const lower = (s: string) => s.toLowerCase();
const isBatchLine = (e: RouterEvent): e is SettlementEvent =>
  e.eventName === 'PayoutSettled' && (e as SettlementEvent).batchRef !== undefined;

export async function applyBlockEvents(
  ctx: Ctx,
  events: readonly RouterEvent[],
  options: ApplyBlockOptions = {},
): Promise<ApplyEventResult[]> {
  const results: (ApplyEventResult | undefined)[] = new Array(events.length).fill(undefined);

  if (options.bulkBatchLines !== false) {
    const byBatch = new Map<string, number[]>();
    events.forEach((e, i) => {
      if (isBatchLine(e)) {
        const key = lower(e.batchRef as string);
        byBatch.set(key, [...(byBatch.get(key) ?? []), i]);
      }
    });
    for (const indexes of byBatch.values()) {
      if (indexes.length < BULK_MIN_LINES) continue;
      const handled = await applyBatchLinesBulk(
        ctx,
        indexes.map((i) => ({ index: i, event: events[i] as SettlementEvent })),
      );
      for (const [index, result] of handled) results[index] = result;
    }
  }

  // Everything not handled in bulk, in the order the chain emitted it (BatchSettled comes after its lines).
  for (let i = 0; i < events.length; i++) {
    if (results[i] === undefined) results[i] = await applyChainEvent(ctx, events[i] as RouterEvent);
  }
  return results as ApplyEventResult[];
}

interface Candidate {
  index: number;
  event: SettlementEvent;
}

async function applyBatchLinesBulk(
  ctx: Ctx,
  candidates: Candidate[],
): Promise<Map<number, ApplyEventResult>> {
  const db = ctx.db;
  const handled = new Map<number, ApplyEventResult>();
  const indexerCtx: Ctx = { ...ctx, actor: { kind: 'indexer' }, orgId: undefined };

  const [stored, payments] = await Promise.all([
    db.chainEvent.findMany({
      where: { txHash: { in: [...new Set(candidates.map((c) => c.event.txHash))] } },
    }),
    db.payment.findMany({ where: { ref: { in: candidates.map((c) => lower(c.event.ref)) } } }),
  ]);
  const storedByKey = new Map<string, ChainEvent>(
    stored.map((s) => [`${s.chainId}|${lower(s.txHash)}|${s.logIndex}`, s]),
  );
  const paymentByRef = new Map<string, Payment>(payments.map((p) => [lower(p.ref), p]));
  const wallets = await db.wallet.findMany({
    where: {
      organizationId: { in: [...new Set(payments.map((p) => p.organizationId))] },
      verifiedAt: { not: null },
    },
    select: { organizationId: true, chainId: true, address: true },
  });
  const isOrgWallet = (p: Payment, from: string) =>
    wallets.some(
      (w) =>
        w.organizationId === p.organizationId &&
        w.chainId === p.chainId &&
        lower(w.address) === lower(from),
    );

  const fast: { index: number; event: SettlementEvent; payment: Payment }[] = [];
  const seenRefs = new Set<string>();
  for (const { index, event } of candidates) {
    const payment = paymentByRef.get(lower(event.ref));
    const row = storedByKey.get(`${event.chainId}|${lower(event.txHash)}|${event.logIndex}`);
    if (!payment) continue; // unknown ref: the one-at-a-time path records it
    if (row) {
      // Stored before. A replay of a line this very event already settled changes nothing; anything else is handled
      // one at a time (an event stored but not yet applied, for example).
      const settledByIt =
        row.processedAt !== null &&
        (payment.status === 'COMPLETED' || payment.status === 'SETTLED_ON_CHAIN') &&
        payment.txHash !== null &&
        lower(payment.txHash) === lower(event.txHash) &&
        payment.logIndex === event.logIndex;
      if (settledByIt) handled.set(index, { kind: 'already_applied' });
      continue;
    }
    if (seenRefs.has(lower(event.ref))) continue; // a repeated ref in one block: the later one is judged one at a time
    if (payment.kind !== 'BATCH_PAYOUT' || payment.invoiceId || payment.paymentLinkId) continue;
    const outcome = evaluateSettlement(
      { ...payment, amount: decimalToBigInt(payment.quotedAmountUnits) },
      event,
      { senderIsOrgWallet: isOrgWallet(payment, event.from) },
    );
    if (outcome.kind !== 'settle') continue;
    seenRefs.add(lower(event.ref));
    fast.push({ index, event, payment });
  }
  if (fast.length === 0) return handled;

  const now = ctx.clock.now();
  // One transaction for the group's writes (the indexer's own block transaction already is one: this joins it).
  await runInTransaction(db, async (tx) => {
    await tx.chainEvent.createMany({
      data: fast.map((f) => ({ ...chainEventData(f.event), processedAt: now, error: null })),
      skipDuplicates: true,
    });
    const ledger = await postOutSettlementsBulk(
      tx,
      fast.map((f) => ({
        paymentId: f.payment.id,
        organizationId: f.payment.organizationId,
        amountUnits: f.event.amount,
        feeUnits: f.event.fee,
        occurredAt: f.event.blockTime,
      })),
    );
    await bulkSettleBatchLines(
      tx,
      indexerCtx,
      fast.map((f) => ({
        payment: f.payment,
        event: f.event,
        ledgerTransactionId: (ledger.get(f.payment.id) as { transactionId: string }).transactionId,
      })),
    );
    // One notification job for the group, not two per line (notifications are after the hackathon; the consumer is a no-op).
    const first = fast[0] as (typeof fast)[number];
    await ctx.jobs.enqueue(tx, {
      name: 'notify',
      data: {
        kind: 'batch.lines_settled',
        batchRef: first.event.batchRef,
        organizationId: first.payment.organizationId,
        lines: fast.length,
      },
      singletonKey: `batch:${lower(first.event.batchRef as string)}:lines:${lower(first.event.txHash)}:${first.event.logIndex}`,
    });
  });
  for (const f of fast) {
    const updated: Payment = {
      ...f.payment,
      status: 'COMPLETED',
      txHash: f.event.txHash,
      logIndex: f.event.logIndex,
      payerAddress: f.event.from,
      settledAt: f.event.blockTime,
      completedAt: now,
    };
    handled.set(f.index, {
      kind: 'settled',
      transition: {
        payment: updated,
        from: f.payment.status,
        to: 'COMPLETED',
        path: ['SETTLED_ON_CHAIN', 'COMPLETED'],
        noop: false,
      },
    });
  }
  return handled;
}
