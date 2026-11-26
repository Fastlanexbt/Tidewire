import type { ChainEvent } from '@tidewire/db';

/** Everything that can move a payment (PAYMENT_ENGINE.md §3.1). The table itself is in transitions.ts. */
export type Trigger =
  | 'submit'
  | 'approve'
  | 'reject'
  | 'reportTx'
  | 'expire'
  | 'chainSettled'
  | 'txFailed'
  | 'complete'
  | 'cancel'
  /** A mismatched event was seen for the payment: recorded, status UNCHANGED (dust cannot freeze a payment). */
  | 'mismatchSeen'
  /** A matching event cannot be settled (for example no single receiving org): hold for admin review. */
  | 'settlementBlocked'
  | 'lateSettlement'
  | 'adminAccept'
  | 'adminMarkFailed'
  | 'providerInitiated'
  | 'providerCompleted'
  | 'providerFailed';

/**
 * A settlement event from the router, normalized across PaymentSettled and PayoutSettled:
 * `from` is the payer (PaymentSettled) or sender (PayoutSettled); `to` is the merchant or recipient.
 */
export interface SettlementEvent {
  chainId: number;
  contract: string;
  eventName: 'PaymentSettled' | 'PayoutSettled';
  txHash: string;
  logIndex: number;
  blockNumber: bigint;
  blockTime: Date;
  ref: string;
  from: string;
  to: string;
  token: string;
  amount: bigint;
  fee: bigint;
  batchRef?: string;
}

/**
 * `BatchSettled(batchRef, sender, token, totalAmount, totalFee, count)`: the batch as a whole. Its lines arrive
 * as `PayoutSettled` events (with the batchRef) and settle their own payments; this one lets the batch itself be
 * completed (M9). It names no single payment.
 */
export interface BatchSettledEvent {
  chainId: number;
  contract: string;
  eventName: 'BatchSettled';
  txHash: string;
  logIndex: number;
  blockNumber: bigint;
  blockTime: Date;
  /** The batchRef. */
  ref: string;
  from: string;
  token: string;
  /** totalAmount. */
  amount: bigint;
  /** totalFee. */
  fee: bigint;
  count: number;
}

/** Every event the indexer reads from the router. */
export type RouterEvent = SettlementEvent | BatchSettledEvent;

export interface TransitionPayload {
  /** reportTx: the transaction hash the client says it submitted. */
  txHash?: string;
  /** reportTx from a public checkout: the ref acts as the bearer secret. */
  ref?: string;
  /** chainSettled, mismatchSeen, settlementBlocked, lateSettlement: the decoded on-chain event. */
  event?: SettlementEvent;
  /** adminAccept: which stored ChainEvent to accept (required when several exist for the ref). */
  chainEventId?: string;
  /** txFailed: 'reverted' | 'tx_not_found'. adminAccept / adminMarkFailed: the REQUIRED written reason. */
  reason?: string;
  /** reject / approve: an optional comment. */
  comment?: string;
  /** mismatchSeen / lateSettlement: what differed. */
  diffs?: Diff[];
  /** mismatchSeen: 'settlement_mismatch' (default) or 'unexpected_sender'. settlementBlocked: why it is blocked. */
  failureCode?: string;
}

export interface Diff {
  field: 'chainId' | 'token' | 'beneficiary' | 'amount' | 'sender' | 'eventName';
  expected: string;
  actual: string;
}

/** Decodes a stored ChainEvent row (args hold bigints as strings) into a SettlementEvent. */
export function eventFromChainEvent(row: ChainEvent): SettlementEvent {
  const a = row.args as Record<string, string | undefined>;
  const isPayment = row.eventName === 'PaymentSettled';
  const from = isPayment ? a.payer : a.sender;
  const to = isPayment ? a.merchant : a.recipient;
  if (!row.ref || !from || !to || !a.token || a.amount === undefined || a.fee === undefined) {
    throw new Error(`ChainEvent ${row.id} is missing fields needed to settle a payment`);
  }
  return {
    chainId: row.chainId,
    contract: row.contract,
    eventName: isPayment ? 'PaymentSettled' : 'PayoutSettled',
    txHash: row.txHash,
    logIndex: row.logIndex,
    blockNumber: row.blockNumber,
    blockTime: row.blockTime,
    ref: row.ref,
    from,
    to,
    token: a.token,
    amount: BigInt(a.amount),
    fee: BigInt(a.fee),
    batchRef: a.batchRef,
  };
}

/** JSON-safe copy of a value (bigint → string, Date → ISO) for PaymentEvent.data and audit metadata. */
export function toJsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)),
  );
}
