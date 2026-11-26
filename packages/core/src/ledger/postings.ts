import type { DbClient } from '@tidewire/db';
import { post } from './post';
import type { PostingEntry, PostingResult } from './post';

/**
 * The settlement postings (PAYMENT_ENGINE.md §5). Cash basis (ADR-007): nothing is posted when an invoice is
 * sent or cancelled; revenue appears only when a payment settles on chain. A = amount, F = on-chain fee.
 * Entries with a zero amount are left out (a fee of 0 posts no fee lines); the transaction still balances.
 */

interface Base {
  /** The payment whose settlement this is (used in the idempotency key). */
  paymentId: string;
  organizationId: string;
  amountUnits: bigint;
  feeUnits: bigint;
  occurredAt: Date;
}

const entry = (
  account: PostingEntry['account'],
  organizationId: string | null,
  side: PostingEntry['side'],
  units: bigint,
): PostingEntry[] => (units > 0n ? [{ account, organizationId, side, units }] : []);

function feeLines(organizationId: string, fee: bigint): PostingEntry[] {
  return [
    ...entry('org:fees_paid', organizationId, 'DEBIT', fee),
    ...entry('platform:fee_clearing', null, 'DEBIT', fee),
    ...entry('platform:fee_revenue', null, 'CREDIT', fee),
  ];
}

/**
 * IN settlement, for invoices AND payment links (the merchant is the org). Fee comes out of the receipt.
 *   DR wallet_clearing A−F · DR fees_paid F · CR revenue_collected A · DR fee_clearing F · CR fee_revenue F
 */
export function postInSettlement(db: DbClient, p: Base): Promise<PostingResult> {
  return post(db, {
    idempotencyKey: `payment:${p.paymentId}:settle`,
    paymentId: p.paymentId,
    description: 'Payment received',
    occurredAt: p.occurredAt,
    entries: [
      ...entry('org:wallet_clearing', p.organizationId, 'DEBIT', p.amountUnits - p.feeUnits),
      ...entry('org:revenue_collected', p.organizationId, 'CREDIT', p.amountUnits),
      ...feeLines(p.organizationId, p.feeUnits),
    ],
  });
}

/**
 * OUT settlement (payout, batch line, and the SENDER side of an individual TRANSFER). The recipient gets A;
 * the fee is charged on top, so the sender's wallet loses A+F.
 *   DR payouts_sent A · DR fees_paid F · CR wallet_clearing A+F · DR fee_clearing F · CR fee_revenue F
 */
export const outSettlementEntries = (p: Base): PostingEntry[] => [
  ...entry('org:payouts_sent', p.organizationId, 'DEBIT', p.amountUnits),
  ...entry('org:wallet_clearing', p.organizationId, 'CREDIT', p.amountUnits + p.feeUnits),
  ...feeLines(p.organizationId, p.feeUnits),
];

export const outSettlementKey = (paymentId: string): string => `payment:${paymentId}:settle`;

export function postOutSettlement(db: DbClient, p: Base): Promise<PostingResult> {
  return post(db, {
    idempotencyKey: outSettlementKey(p.paymentId),
    paymentId: p.paymentId,
    description: 'Payment sent',
    occurredAt: p.occurredAt,
    entries: outSettlementEntries(p),
  });
}

/**
 * INTERNAL_TRANSFER, SENDER side (entity E1 → sibling entity E2). Same as OUT settlement, but the principal
 * goes to internal_transfers_out so consolidated reports can eliminate it. The fee is a real cost to E1.
 *   DR internal_transfers_out A · DR fees_paid F · CR wallet_clearing A+F · DR fee_clearing F · CR fee_revenue F
 */
export function postInternalOut(db: DbClient, p: Base): Promise<PostingResult> {
  return post(db, {
    idempotencyKey: `payment:${p.paymentId}:settle`,
    paymentId: p.paymentId,
    description: 'Internal transfer sent',
    occurredAt: p.occurredAt,
    entries: [
      ...entry('org:internal_transfers_out', p.organizationId, 'DEBIT', p.amountUnits),
      ...entry('org:wallet_clearing', p.organizationId, 'CREDIT', p.amountUnits + p.feeUnits),
      ...feeLines(p.organizationId, p.feeUnits),
    ],
  });
}

export interface ReceivedPosting {
  /** The SENDER's payment id: it keys the posting (`payment:{id}:settle:recv`). */
  senderPaymentId: string;
  /** The receiver's own (mirror) payment record, which the ledger transaction is attached to. */
  mirrorPaymentId: string;
  receiverOrganizationId: string;
  amountUnits: bigint;
  occurredAt: Date;
  kind: 'TRANSFER' | 'INTERNAL_TRANSFER';
}

/**
 * RECEIVER side of a TRANSFER or INTERNAL_TRANSFER (no fee for the receiver).
 *   DR wallet_clearing A · CR transfers_received A        (TRANSFER)
 *   DR wallet_clearing A · CR internal_transfers_in A     (INTERNAL_TRANSFER)
 */
export function postReceived(db: DbClient, p: ReceivedPosting): Promise<PostingResult> {
  const credit = p.kind === 'TRANSFER' ? 'org:transfers_received' : 'org:internal_transfers_in';
  return post(db, {
    idempotencyKey: `payment:${p.senderPaymentId}:settle:recv`,
    paymentId: p.mirrorPaymentId,
    description: p.kind === 'TRANSFER' ? 'Transfer received' : 'Internal transfer received',
    occurredAt: p.occurredAt,
    entries: [
      {
        account: 'org:wallet_clearing',
        organizationId: p.receiverOrganizationId,
        side: 'DEBIT',
        units: p.amountUnits,
      },
      {
        account: credit,
        organizationId: p.receiverOrganizationId,
        side: 'CREDIT',
        units: p.amountUnits,
      },
    ],
  });
}

export type SenderKind =
  'INVOICE' | 'PAYMENT_LINK' | 'PAYOUT' | 'BATCH_PAYOUT' | 'TRANSFER' | 'INTERNAL_TRANSFER';

/** Picks the right settlement posting for a payment kind. */
export function postSettlementFor(db: DbClient, kind: SenderKind, p: Base): Promise<PostingResult> {
  switch (kind) {
    case 'INVOICE':
    case 'PAYMENT_LINK':
      return postInSettlement(db, p);
    case 'PAYOUT':
    case 'BATCH_PAYOUT':
    case 'TRANSFER':
      return postOutSettlement(db, p);
    case 'INTERNAL_TRANSFER':
      return postInternalOut(db, p);
  }
}
