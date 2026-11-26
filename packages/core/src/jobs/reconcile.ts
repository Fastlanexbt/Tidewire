import type { DbClient } from '@tidewire/db';
import { refreshBatchStatus } from '../batches/service';
import type { Ctx } from '../context';
import { InvalidTransitionError } from '../errors';
import { transition } from '../payments/state-machine';

/**
 * The reconciler (PAYMENT_ENGINE.md §3.1 and §7): a payment in SETTLING is checked against the chain directly, so a
 * transaction that reverted (or never existed) does not leave it "Confirming on QIE" forever.
 *
 *   receipt reverted                         → FAILED (`reverted`)          (UNDER_REVIEW if mismatched money was seen)
 *   no receipt 30 minutes after submission   → FAILED (`tx_not_found`)
 *   receipt succeeded, no router event for   → FAILED (`tx_not_found`) after the same 30 minutes: the reported
 *     this payment's ref                       transaction paid something else, not this payment
 *   receipt succeeded, event seen or recent  → nothing: the INDEXER is what completes a payment, never this job
 *
 * It acts as the `reconciler` actor, which the state machine allows to fail a payment and nothing else.
 */

/** A payment is first checked this long after the transaction was reported (the indexer usually wins by then). */
export const RECONCILE_AFTER_MS = 60_000;
/** After this long without a receipt (or without a router event) the reported transaction is given up on. */
export const NOT_FOUND_AFTER_MS = 30 * 60_000;

export type ReconcileOutcome =
  | 'skipped'
  | 'pending'
  | 'awaiting_indexer'
  | 'failed_reverted'
  | 'failed_not_found'
  | 'under_review';

export async function reconcilePayment(ctx: Ctx, paymentId: string): Promise<ReconcileOutcome> {
  const payment = await ctx.db.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status !== 'SETTLING' || !payment.txHash) return 'skipped';

  const now = ctx.clock.now();
  const reportedAt = payment.submittedAt ?? payment.updatedAt;
  const tooOld = now.getTime() - reportedAt.getTime() >= NOT_FOUND_AFTER_MS;

  const receipt = await ctx.chain.getTransactionReceipt(payment.txHash);
  let reason: 'reverted' | 'tx_not_found';
  if (receipt === null) {
    if (!tooOld) return 'pending';
    reason = 'tx_not_found';
  } else if (receipt.status === 'reverted') {
    reason = 'reverted';
  } else {
    const seen = await ctx.db.chainEvent.findFirst({
      where: { ref: { equals: payment.ref, mode: 'insensitive' } },
      select: { id: true },
    });
    if (seen || !tooOld) return 'awaiting_indexer';
    reason = 'tx_not_found';
  }

  try {
    const result = await transition(
      { ...ctx, actor: { kind: 'reconciler' } },
      payment.id,
      'txFailed',
      {
        reason,
      },
    );
    // A batch whose lines all failed is itself failed (its COMPLETED comes only from BatchSettled).
    if (payment.batchId) await refreshBatchStatus(ctx.db, payment.batchId);
    if (result.to === 'UNDER_REVIEW') return 'under_review';
    return reason === 'reverted' ? 'failed_reverted' : 'failed_not_found';
  } catch (error) {
    // The indexer settled it (or someone else moved it) between the read and the write: nothing left to do.
    if (error instanceof InvalidTransitionError) return 'skipped';
    throw error;
  }
}

/** Payments the sweep should reconcile: reported at least `afterMs` ago and still SETTLING. */
export async function findPaymentsToReconcile(
  db: DbClient,
  now: Date,
  afterMs = RECONCILE_AFTER_MS,
  limit = 100,
  organizationId?: string,
): Promise<string[]> {
  const rows = await db.payment.findMany({
    where: {
      status: 'SETTLING',
      txHash: { not: null },
      submittedAt: { lte: new Date(now.getTime() - afterMs) },
      ...(organizationId ? { organizationId } : {}),
    },
    orderBy: { submittedAt: 'asc' },
    take: limit,
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
