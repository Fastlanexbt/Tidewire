import type { DbClient } from '@tidewire/db';

/**
 * The small scheduled jobs (PAYMENT_ENGINE.md §7). They touch no payment: payment status only ever changes through
 * the state machine. Each takes the database and "now" so tests control time, and an optional organization so a test
 * on the shared database touches only its own rows (the real jobs pass none and sweep everything).
 */

/** expire-links: ACTIVE payment links past their `expiresAt` become EXPIRED. Returns how many. */
export async function expireDueLinks(
  db: DbClient,
  now: Date,
  organizationId?: string,
): Promise<number> {
  const result = await db.paymentLink.updateMany({
    where: {
      status: 'ACTIVE',
      expiresAt: { lt: now },
      ...(organizationId ? { organizationId } : {}),
    },
    data: { status: 'EXPIRED' },
  });
  return result.count;
}

/**
 * invoice-overdue (logic only until invoices exist in M7): SENT and VIEWED invoices past their `dueDate` become
 * OVERDUE. PARTIALLY_PAID is never set in H0, so it is not handled here. Returns how many.
 */
export async function markOverdueInvoices(
  db: DbClient,
  now: Date,
  organizationId?: string,
): Promise<number> {
  const result = await db.invoice.updateMany({
    where: {
      status: { in: ['SENT', 'VIEWED'] },
      dueDate: { lt: now },
      ...(organizationId ? { organizationId } : {}),
    },
    data: { status: 'OVERDUE' },
  });
  return result.count;
}

/** idempotency-gc: Idempotency-Key records older than 7 days are deleted. Returns how many. */
export const IDEMPOTENCY_RETENTION_DAYS = 7;
export async function deleteOldIdempotencyKeys(db: DbClient, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - IDEMPOTENCY_RETENTION_DAYS * 24 * 3_600_000);
  const result = await db.idempotencyKey.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return result.count;
}
