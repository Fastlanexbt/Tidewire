import { refreshBatchStatus } from '../batches/service';
import type { Ctx } from '../context';
import { InvalidTransitionError } from '../errors';
import { transition } from '../payments/state-machine';

/**
 * expire-intents (PAYMENT_ENGINE.md §7): payments still AWAITING_FUNDING past their `expiresAt` are expired through
 * the state machine's `expire` trigger. The machine itself decides where each goes: EXPIRED normally, or
 * UNDER_REVIEW when transfers that did not match were seen meanwhile and no matching one arrived (§3.3), so a human
 * looks at money that moved. A payment that moved between the read and the write is skipped, not an error.
 */

export interface ExpireResult {
  expired: number;
  underReview: number;
  skipped: number;
}

export async function expireDueIntents(
  ctx: Ctx,
  options: {
    limit?: number;
    /** Only this organization's payments (tests, and a future per-organization admin tool). */ organizationId?: string;
  } = {},
): Promise<ExpireResult> {
  const now = ctx.clock.now();
  const due = await ctx.db.payment.findMany({
    where: {
      status: 'AWAITING_FUNDING',
      expiresAt: { lt: now },
      ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    },
    orderBy: { expiresAt: 'asc' },
    take: options.limit ?? 200,
    select: { id: true, batchId: true },
  });
  const result: ExpireResult = { expired: 0, underReview: 0, skipped: 0 };
  for (const { id, batchId } of due) {
    try {
      const done = await transition({ ...ctx, actor: { kind: 'system' } }, id, 'expire');
      if (done.to === 'UNDER_REVIEW') result.underReview += 1;
      else result.expired += 1;
      // A batch whose lines all expired is itself over.
      if (batchId) await refreshBatchStatus(ctx.db, batchId);
    } catch (error) {
      if (error instanceof InvalidTransitionError) result.skipped += 1;
      else throw error;
    }
  }
  return result;
}
