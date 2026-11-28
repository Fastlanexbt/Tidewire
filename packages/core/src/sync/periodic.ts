import type { Ctx } from '../context';
import {
  deleteOldIdempotencyKeys,
  expireDueIntents,
  expireDueLinks,
  findPaymentsToReconcile,
  markOverdueInvoices,
  reconcilePayment,
  RECONCILE_AFTER_MS,
} from '../jobs';

/**
 * The periodic work the always-on worker used to run through pg-boss crons, as plain functions the serverless sync calls
 * inside its time budget:
 *
 *   every sync:      reconcile payments stuck in SETTLING (a receipt says failed, or the transaction vanished),
 *                    expire payment intents that ran out of time
 *   housekeeping:    expire payment links, mark overdue invoices, delete old idempotency keys (at most every 10 minutes)
 *
 * There is no notification or email outbox to flush: the `notify` jobs the state machine writes have no consumer (the
 * notifications feature is after the hackathon), and auth emails (verification, password reset) are sent inline.
 */

export const HOUSEKEEPING_EVERY_MS = 10 * 60_000;
const RECONCILE_BATCH = 100;

export interface PeriodicResult {
  reconciled: number;
  reconcileOutcomes: Record<string, number>;
  intentsExpired: number;
  intentsUnderReview: number;
  housekeeping: { linksExpired: number; invoicesOverdue: number; keysDeleted: number } | null;
  /** True when the time budget ran out before everything was done (the next sync carries on). */
  cutShort: boolean;
}

export async function runPeriodicWork(
  ctx: Ctx,
  options: { deadlineMs: number; now: () => number; housekeeping: boolean },
): Promise<PeriodicResult> {
  const result: PeriodicResult = {
    reconciled: 0,
    reconcileOutcomes: {},
    intentsExpired: 0,
    intentsUnderReview: 0,
    housekeeping: null,
    cutShort: false,
  };
  const timeLeft = () => options.deadlineMs - options.now() > 0;

  const ids = await findPaymentsToReconcile(
    ctx.db,
    ctx.clock.now(),
    RECONCILE_AFTER_MS,
    RECONCILE_BATCH,
  );
  for (const id of ids) {
    if (!timeLeft()) {
      result.cutShort = true;
      return result;
    }
    const outcome = await reconcilePayment(ctx, id);
    result.reconciled += 1;
    result.reconcileOutcomes[outcome] = (result.reconcileOutcomes[outcome] ?? 0) + 1;
  }

  if (!timeLeft()) {
    result.cutShort = true;
    return result;
  }
  const intents = await expireDueIntents(ctx);
  result.intentsExpired = intents.expired;
  result.intentsUnderReview = intents.underReview;

  if (options.housekeeping) {
    if (!timeLeft()) {
      result.cutShort = true;
      return result;
    }
    const now = ctx.clock.now();
    result.housekeeping = {
      linksExpired: await expireDueLinks(ctx.db, now),
      invoicesOverdue: await markOverdueInvoices(ctx.db, now),
      keysDeleted: await deleteOldIdempotencyKeys(ctx.db, now),
    };
  }
  return result;
}
