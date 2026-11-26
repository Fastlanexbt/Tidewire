import {
  deleteOldIdempotencyKeys,
  expireDueIntents,
  expireDueLinks,
  findPaymentsToReconcile,
  markOverdueInvoices,
  reconcilePayment,
  RECONCILE_AFTER_MS,
} from '@tidewire/core';
import type { Ctx } from '@tidewire/core';
import type { Logger } from '../logger';

/**
 * The job bodies, as plain functions over a service context, so the same code runs from a pg-boss worker and,
 * in tests, directly. The business logic itself lives in @tidewire/core (CLAUDE.md rule 16); these only connect it
 * to the clock and the queue.
 */

export const JOB_NAMES = {
  reconcileSweep: 'reconcile-sweep',
  reconcilePayment: 'reconcile-payment',
  expireIntents: 'expire-intents',
  expireLinks: 'expire-links',
  invoiceOverdue: 'invoice-overdue',
  idempotencyGc: 'idempotency-gc',
  notify: 'notify',
} as const;

/** cron (UTC) for each recurring job; pg-boss's own scheduler runs them. */
export const SCHEDULES: Record<string, string> = {
  [JOB_NAMES.reconcileSweep]: '* * * * *',
  [JOB_NAMES.expireIntents]: '* * * * *',
  [JOB_NAMES.expireLinks]: '*/5 * * * *',
  [JOB_NAMES.invoiceOverdue]: '0 * * * *',
  [JOB_NAMES.idempotencyGc]: '0 2 * * *',
};

/** How a handler queues a per-entity job (pg-boss `send` with a singletonKey). */
export type Enqueue = (
  name: string,
  data: Record<string, unknown>,
  singletonKey: string,
) => Promise<void>;

export interface HandlerDeps {
  ctx: Ctx;
  enqueue: Enqueue;
  log: Logger;
  /** How long a reported transaction waits before the first reconcile (default 60 s). */
  reconcileAfterMs?: number;
  /** Only this organization's payments: for tests on a shared database. The real worker leaves it unset. */
  organizationId?: string;
}

/**
 * reconcile-sweep: finds payments in SETTLING for at least a minute and queues one `reconcile-payment` job per
 * payment, keyed `reconcile:{id}`, so a payment is never reconciled twice at once however often the sweep runs.
 */
export async function reconcileSweep(deps: HandlerDeps): Promise<number> {
  const ids = await findPaymentsToReconcile(
    deps.ctx.db,
    deps.ctx.clock.now(),
    deps.reconcileAfterMs ?? RECONCILE_AFTER_MS,
    100,
    deps.organizationId,
  );
  for (const id of ids) {
    await deps.enqueue(JOB_NAMES.reconcilePayment, { paymentId: id }, `reconcile:${id}`);
  }
  return ids.length;
}

export async function reconcileOne(deps: HandlerDeps, paymentId: string): Promise<string> {
  const outcome = await reconcilePayment(deps.ctx, paymentId);
  deps.log('job.reconcile-payment', { paymentId, outcome });
  return outcome;
}

export async function runExpireIntents(deps: HandlerDeps) {
  const result = await expireDueIntents(deps.ctx);
  if (result.expired + result.underReview + result.skipped > 0)
    deps.log('job.expire-intents', { ...result });
  return result;
}

export async function runExpireLinks(deps: HandlerDeps): Promise<number> {
  const count = await expireDueLinks(deps.ctx.db, deps.ctx.clock.now());
  if (count > 0) deps.log('job.expire-links', { expired: count });
  return count;
}

export async function runInvoiceOverdue(deps: HandlerDeps): Promise<number> {
  const count = await markOverdueInvoices(deps.ctx.db, deps.ctx.clock.now());
  if (count > 0) deps.log('job.invoice-overdue', { overdue: count });
  return count;
}

export async function runIdempotencyGc(deps: HandlerDeps): Promise<number> {
  const count = await deleteOldIdempotencyKeys(deps.ctx.db, deps.ctx.clock.now());
  if (count > 0) deps.log('job.idempotency-gc', { deleted: count });
  return count;
}
