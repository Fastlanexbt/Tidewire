import type { Payment, PaymentStatus } from '@tidewire/db';
import type { Diff, SettlementEvent } from './types';

/**
 * Matching a chain event to a payment (PAYMENT_ENGINE.md §3.3). Pure: no database. The caller (the indexer,
 * M6) supplies `senderIsOrgWallet` for OUT payments and then calls transition() with the returned trigger.
 *
 * H0 has no partial payments and the intent fixes the amount, so ANY different amount (smaller or larger)
 * is a mismatch: it means the intent was bypassed.
 */

export type MatchOutcome =
  /** Everything matches: call transition(..., 'chainSettled'). */
  | { kind: 'settle'; trigger: 'chainSettled' }
  /**
   * Same ref, but something differs: call transition(..., 'mismatchSeen'). That RECORDS the event and leaves
   * the payment's status alone, so a stray transfer (dust) cannot freeze a payment: a matching event that
   * arrives later still settles it normally.
   */
  | {
      kind: 'mismatch_seen';
      trigger: 'mismatchSeen';
      failureCode: 'settlement_mismatch' | 'unexpected_sender';
      diffs: Diff[];
    }
  /** The payment had already expired, failed or been cancelled but money moved: 'lateSettlement'. */
  | { kind: 'late'; trigger: 'lateSettlement'; diffs: Diff[] }
  /** The very same event (txHash + logIndex) was already applied: a replay, nothing to do. */
  | { kind: 'noop'; reason: 'already_applied' }
  /** Record the ChainEvent with `error = reason` and change nothing. */
  | {
      kind: 'ignore';
      reason: 'ref_reused_after_settlement' | 'under_review' | 'not_yet_payable';
      diffs: Diff[];
    };

const lower = (s: string) => s.toLowerCase();

const IN_KINDS = new Set(['INVOICE', 'PAYMENT_LINK']);

export type MatchablePayment = Pick<
  Payment,
  | 'status'
  | 'kind'
  | 'chainId'
  | 'tokenAddress'
  | 'beneficiaryAddress'
  | 'amountUnits'
  | 'txHash'
  | 'logIndex'
> & { amount: bigint };

/** What differs between the payment and the event ([] means they match). */
export function diffEvent(
  payment: MatchablePayment,
  event: SettlementEvent,
  senderIsOrgWallet: boolean,
): Diff[] {
  const diffs: Diff[] = [];
  const expectedEvent = IN_KINDS.has(payment.kind) ? 'PaymentSettled' : 'PayoutSettled';
  if (event.eventName !== expectedEvent)
    diffs.push({ field: 'eventName', expected: expectedEvent, actual: event.eventName });
  if (event.chainId !== payment.chainId)
    diffs.push({
      field: 'chainId',
      expected: String(payment.chainId),
      actual: String(event.chainId),
    });
  if (lower(event.token) !== lower(payment.tokenAddress))
    diffs.push({ field: 'token', expected: payment.tokenAddress, actual: event.token });
  if (lower(event.to) !== lower(payment.beneficiaryAddress)) {
    diffs.push({ field: 'beneficiary', expected: payment.beneficiaryAddress, actual: event.to });
  }
  if (event.amount !== payment.amount)
    diffs.push({
      field: 'amount',
      expected: payment.amount.toString(),
      actual: event.amount.toString(),
    });
  // OUT payments: the sender must be one of the organization's verified wallets.
  if (expectedEvent === 'PayoutSettled' && !senderIsOrgWallet) {
    diffs.push({
      field: 'sender',
      expected: "one of the organization's verified wallets",
      actual: event.from,
    });
  }
  return diffs;
}

export function evaluateSettlement(
  payment: MatchablePayment,
  event: SettlementEvent,
  opts: { senderIsOrgWallet?: boolean } = {},
): MatchOutcome {
  const diffs = diffEvent(payment, event, opts.senderIsOrgWallet ?? true);
  const status: PaymentStatus = payment.status;

  switch (status) {
    case 'AWAITING_FUNDING':
    case 'SETTLING': {
      if (diffs.length === 0) return { kind: 'settle', trigger: 'chainSettled' };
      const onlySender = diffs.length === 1 && diffs[0]?.field === 'sender';
      return {
        kind: 'mismatch_seen',
        trigger: 'mismatchSeen',
        failureCode: onlySender ? 'unexpected_sender' : 'settlement_mismatch',
        diffs,
      };
    }
    case 'EXPIRED':
    case 'FAILED':
    case 'CANCELLED':
      // The money moved even though we had given up on this payment: it must be recorded (admin resolves).
      return { kind: 'late', trigger: 'lateSettlement', diffs };
    case 'SETTLED_ON_CHAIN':
    case 'COMPLETED':
    case 'PAYOUT_PROCESSING':
      if (
        payment.txHash !== null &&
        payment.logIndex !== null &&
        payment.txHash.toLowerCase() === event.txHash.toLowerCase() &&
        payment.logIndex === event.logIndex
      ) {
        return { kind: 'noop', reason: 'already_applied' };
      }
      // A finished payment is final. A later event carrying the same ref (the contract allows it when other
      // parameters differ, for example a dust front-run) is recorded but never changes the payment.
      return { kind: 'ignore', reason: 'ref_reused_after_settlement', diffs };
    case 'UNDER_REVIEW':
      return { kind: 'ignore', reason: 'under_review', diffs };
    case 'DRAFT':
    case 'PENDING_APPROVAL':
      return { kind: 'ignore', reason: 'not_yet_payable', diffs };
    case 'REFUNDED':
      return { kind: 'ignore', reason: 'ref_reused_after_settlement', diffs };
  }
}
