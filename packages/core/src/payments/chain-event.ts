import type { ChainEvent, DbClient } from '@tidewire/db';
import type { RouterEvent } from './types';

/** The decoded arguments as stored: bigints as strings, field names as the router's own. */
function argsOf(e: RouterEvent): Record<string, string> {
  switch (e.eventName) {
    case 'PaymentSettled':
      return {
        payer: e.from,
        merchant: e.to,
        token: e.token,
        amount: e.amount.toString(),
        fee: e.fee.toString(),
      };
    case 'PayoutSettled':
      return {
        sender: e.from,
        recipient: e.to,
        token: e.token,
        amount: e.amount.toString(),
        fee: e.fee.toString(),
        ...(e.batchRef ? { batchRef: e.batchRef } : {}),
      };
    case 'BatchSettled':
      return {
        sender: e.from,
        token: e.token,
        totalAmount: e.amount.toString(),
        totalFee: e.fee.toString(),
        count: e.count.toString(),
      };
  }
}

/** The row stored for a decoded router event (shared by the one-at-a-time and the bulk path). */
export const chainEventData = (e: RouterEvent) => ({
  chainId: e.chainId,
  txHash: e.txHash,
  logIndex: e.logIndex,
  contract: e.contract,
  eventName: e.eventName,
  blockNumber: e.blockNumber,
  blockTime: e.blockTime,
  ref: e.ref,
  args: argsOf(e),
});

/**
 * Stores a decoded router event as a `ChainEvent` row, idempotently (unique on chainId + txHash + logIndex).
 * `args` holds bigint values as strings, in the shape `eventFromChainEvent()` reads back, which is what an
 * admin's `accept_as_settled` later settles from.
 */
export async function recordChainEvent(
  db: DbClient,
  e: RouterEvent,
): Promise<{ row: ChainEvent; created: boolean }> {
  const key = { chainId: e.chainId, txHash: e.txHash, logIndex: e.logIndex };
  const existing = await db.chainEvent.findUnique({ where: { chainId_txHash_logIndex: key } });
  if (existing) return { row: existing, created: false };

  try {
    const row = await db.chainEvent.create({ data: chainEventData(e) });
    return { row, created: true };
  } catch (error) {
    // Two workers recorded the same event at once: the loser reads the winner's row.
    const raced = await db.chainEvent.findUnique({ where: { chainId_txHash_logIndex: key } });
    if (raced) return { row: raced, created: false };
    throw error;
  }
}
