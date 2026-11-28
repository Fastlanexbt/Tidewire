import type { RouterEvent } from '../payments/types';

/**
 * Router logs → the events the domain core understands. `PaymentSettled`, `PayoutSettled` and `BatchSettled` are
 * the only router events that carry money (TokenAllowed, FeesUpdated and the rest are admin events and are
 * skipped). Addresses keep the checksummed form viem decodes; refs are lower-case hex.
 */

/** The part of a decoded viem log this file reads (kept minimal so tests can build one by hand). */
export interface RawRouterLog {
  eventName: string;
  args: Record<string, unknown>;
  transactionHash: string | null;
  logIndex: number | null;
  blockNumber: bigint | null;
  removed?: boolean;
}

const ZERO_BYTES32 = `0x${'0'.repeat(64)}`;

const str = (v: unknown): string => String(v);
const big = (v: unknown): bigint => (typeof v === 'bigint' ? v : BigInt(str(v)));

/** Returns null for an event the indexer ignores, or throws if a money event is missing a field. */
export function decodeRouterLog(
  log: RawRouterLog,
  context: { chainId: number; contract: string; blockTime: Date },
): RouterEvent | null {
  if (log.removed) return null;
  if (!['PaymentSettled', 'PayoutSettled', 'BatchSettled'].includes(log.eventName)) return null;
  if (log.transactionHash === null || log.logIndex === null || log.blockNumber === null) {
    throw new Error(
      `A ${log.eventName} log has no transaction hash, index or block (pending log?)`,
    );
  }
  const base = {
    chainId: context.chainId,
    contract: context.contract,
    txHash: log.transactionHash.toLowerCase(),
    logIndex: log.logIndex,
    blockNumber: log.blockNumber,
    blockTime: context.blockTime,
  };
  const a = log.args;
  switch (log.eventName) {
    case 'PaymentSettled':
      return {
        ...base,
        eventName: 'PaymentSettled',
        ref: str(a.ref).toLowerCase(),
        from: str(a.payer),
        to: str(a.merchant),
        token: str(a.token),
        amount: big(a.amount),
        fee: big(a.fee),
      };
    case 'PayoutSettled': {
      const batchRef = str(a.batchRef ?? ZERO_BYTES32).toLowerCase();
      return {
        ...base,
        eventName: 'PayoutSettled',
        ref: str(a.ref).toLowerCase(),
        from: str(a.sender),
        to: str(a.recipient),
        token: str(a.token),
        amount: big(a.amount),
        fee: big(a.fee),
        // A payout outside a batch carries the zero batchRef; that is "no batch", not a batch.
        batchRef: batchRef === ZERO_BYTES32 ? undefined : batchRef,
      };
    }
    default:
      return {
        ...base,
        eventName: 'BatchSettled',
        ref: str(a.batchRef).toLowerCase(),
        from: str(a.sender),
        token: str(a.token),
        amount: big(a.totalAmount),
        fee: big(a.totalFee),
        count: Number(big(a.count)),
      };
  }
}
