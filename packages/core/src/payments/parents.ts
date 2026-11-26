import type { DbClient } from '@tidewire/db';
import { bigIntToDecimal, decimalToBigInt } from '@tidewire/db';

/**
 * Parent updates after a payment settles (PAYMENT_ENGINE.md §3.4). H0 has NO partial payments: the payer
 * always pays the full outstanding amount, so PARTIALLY_PAID is never set. Rows are locked FOR UPDATE so two
 * payments settling at once on the same invoice cannot lose an update.
 */

export interface InvoiceUpdate {
  paidUnits: bigint;
  totalUnits: bigint;
  /** True when this payment brought the invoice to PAID. */
  becamePaid: boolean;
  /** Paid beyond the total (flagged for follow-up; there is no refund flow in H0). */
  overpaidUnits: bigint;
  /** Money arrived for an invoice that was already cancelled (flagged for follow-up). */
  paidAfterCancel: boolean;
}

/** invoice.paidUnits += amount; PAID when paidUnits >= totalUnits. A different amount never gets here. */
export async function applyToInvoice(
  db: DbClient,
  invoiceId: string,
  amountUnits: bigint,
  at: Date,
): Promise<InvoiceUpdate> {
  await db.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} FOR UPDATE`;
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  const total = decimalToBigInt(invoice.totalUnits);
  const paid = decimalToBigInt(invoice.paidUnits) + amountUnits;
  const cancelled = invoice.status === 'CANCELLED';
  const becamePaid = !cancelled && invoice.status !== 'PAID' && paid >= total;
  await db.invoice.update({
    where: { id: invoiceId },
    data: {
      paidUnits: bigIntToDecimal(paid),
      ...(becamePaid ? { status: 'PAID', paidAt: at } : {}),
    },
  });
  return {
    paidUnits: paid,
    totalUnits: total,
    becamePaid,
    overpaidUnits: paid > total ? paid - total : 0n,
    paidAfterCancel: cancelled,
  };
}

export interface LinkUpdate {
  closed: boolean;
  invoice?: InvoiceUpdate;
}

/** link.paymentsCount += 1; a single-use link becomes PAID; a link tied to an invoice also updates the invoice. */
export async function applyToLink(
  db: DbClient,
  linkId: string,
  amountUnits: bigint,
  at: Date,
): Promise<LinkUpdate> {
  await db.$queryRaw`SELECT id FROM "PaymentLink" WHERE id = ${linkId} FOR UPDATE`;
  const link = await db.paymentLink.findUniqueOrThrow({ where: { id: linkId } });
  const closes = link.singleUse && link.status === 'ACTIVE';
  await db.paymentLink.update({
    where: { id: linkId },
    data: { paymentsCount: { increment: 1 }, ...(closes ? { status: 'PAID' } : {}) },
  });
  const invoice = link.invoiceId
    ? await applyToInvoice(db, link.invoiceId, amountUnits, at)
    : undefined;
  return { closed: closes, invoice };
}

export interface BatchUpdate {
  outcome: 'completed' | 'failed' | 'waiting' | 'not_found';
  expected: number;
  completedLines: number;
}

/**
 * BatchSettled: the batch is COMPLETED once every line payment is COMPLETED and the count matches the
 * event; a count mismatch FAILS the batch (the caller raises an alert).
 */
export async function applyBatchSettled(
  db: DbClient,
  batchRef: string,
  eventCount: bigint,
  at: Date,
  txHash?: string,
): Promise<BatchUpdate> {
  const batch = await db.batch.findFirst({
    where: { ref: { equals: batchRef, mode: 'insensitive' } },
  });
  if (!batch) return { outcome: 'not_found', expected: 0, completedLines: 0 };
  // The chain is the truth about which transaction paid the batch (the browser may not have reported it yet).
  if (txHash && batch.txHash === null) {
    await db.batch.update({ where: { id: batch.id }, data: { txHash } });
  }
  const lines = await db.payment.findMany({
    where: { batchId: batch.id },
    select: { status: true },
  });
  const completedLines = lines.filter((l) => l.status === 'COMPLETED').length;
  const expected = lines.length;
  if (BigInt(expected) !== eventCount) {
    await db.batch.update({ where: { id: batch.id }, data: { status: 'FAILED' } });
    return { outcome: 'failed', expected, completedLines };
  }
  if (completedLines === expected) {
    await db.batch.update({
      where: { id: batch.id },
      data: { status: 'COMPLETED', settledAt: at },
    });
    return { outcome: 'completed', expected, completedLines };
  }
  return { outcome: 'waiting', expected, completedLines };
}
