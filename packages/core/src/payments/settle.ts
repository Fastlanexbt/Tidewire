import type { DbClient, Payment, Prisma } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { bigIntToDecimal } from '@tidewire/db';
import { postReceived, postSettlementFor } from '../ledger';
import { applyToInvoice, applyToLink } from './parents';
import type { InvoiceUpdate } from './parents';
import { findReceiverOrg } from './receiver';
import { createMirrorPayment } from './state-machine-writes';
import type { SettlementEvent } from './types';

export interface SettleResult {
  /** Fields to write on the payment together with the new status. */
  patch: Prisma.PaymentUncheckedUpdateInput;
  /** Facts for the PaymentEvent.data and audit metadata. */
  data: Record<string, unknown>;
}

/**
 * Everything that happens when a payment settles (PAYMENT_ENGINE.md §3.3 steps 3–4), inside the caller's
 * transaction: record the ON-CHAIN values, post the ledger, update the parent invoice / link, and for
 * a TRANSFER / INTERNAL_TRANSFER post the receiver side and create the mirror payment.
 *
 * The on-chain amount and fee are the truth: they replace the quoted values (they only differ when an
 * admin accepted an under- or over-payment).
 */
export async function settlePayment(
  tx: DbClient,
  payment: Payment,
  event: SettlementEvent,
): Promise<SettleResult> {
  const amount = event.amount;
  const fee = event.fee;
  const net = payment.direction === 'IN' ? amount - fee : amount + fee;
  const data: Record<string, unknown> = {
    amountUnits: amount,
    feeUnits: fee,
    netUnits: net,
    txHash: event.txHash,
    logIndex: event.logIndex,
  };

  // Ledger (cash basis). Idempotent per payment, so a replay never double-posts.
  const posted = await postSettlementFor(tx, payment.kind, {
    paymentId: payment.id,
    organizationId: payment.organizationId,
    amountUnits: amount,
    feeUnits: fee,
    occurredAt: event.blockTime,
  });
  data.ledgerTransactionId = posted.transactionId;

  // Parent records.
  let invoice: InvoiceUpdate | undefined;
  if (payment.paymentLinkId) {
    const link = await applyToLink(tx, payment.paymentLinkId, amount, event.blockTime);
    invoice = link.invoice;
    data.linkClosed = link.closed;
  } else if (payment.invoiceId) {
    invoice = await applyToInvoice(tx, payment.invoiceId, amount, event.blockTime);
  }
  if (invoice) {
    data.invoicePaidUnits = invoice.paidUnits;
    if (invoice.becamePaid) data.invoiceBecamePaid = true;
    // Flag, don't hide: there is no refund flow in H0, so someone must follow up.
    if (invoice.overpaidUnits > 0n) data.overpaidUnits = invoice.overpaidUnits;
    if (invoice.paidAfterCancel) data.paidAfterCancel = true;
  }

  // Receiver side of a transfer between Tidewire users / sibling entities.
  if (payment.kind === 'TRANSFER' || payment.kind === 'INTERNAL_TRANSFER') {
    const receiver = await findReceiverOrg(tx, payment.chainId, event.to, payment.organizationId);
    if (receiver.kind === 'found') {
      const mirror = await createMirrorPayment(tx, {
        original: payment,
        receiverOrganizationId: receiver.organizationId,
        event,
      });
      await postReceived(tx, {
        senderPaymentId: payment.id,
        mirrorPaymentId: mirror.id,
        receiverOrganizationId: receiver.organizationId,
        amountUnits: amount,
        occurredAt: event.blockTime,
        kind: payment.kind,
      });
      data.mirrorPaymentId = mirror.id;
      data.receiverOrganizationId = receiver.organizationId;
    }
  }

  return {
    patch: {
      payerAddress: event.from,
      txHash: event.txHash,
      blockNumber: event.blockNumber,
      logIndex: event.logIndex,
      settledAt: event.blockTime,
      amountUnits: bigIntToDecimal(amount),
      feeUnits: bigIntToDecimal(fee),
      netUnits: bigIntToDecimal(net),
    },
    data,
  };
}

/** The payment's current amount as bigint (a small convenience for callers and tests). */
export const paymentAmount = (p: Pick<Payment, 'amountUnits'>): bigint =>
  decimalToBigInt(p.amountUnits);
