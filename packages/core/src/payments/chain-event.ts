import type { ChainEvent, DbClient } from '@tidewire/db';
import type { SettlementEvent } from './types';

/**
 * Stores a decoded router event as a `ChainEvent` row, idempotently (unique on chainId + txHash + logIndex).
 * `args` holds bigint values as strings, in the shape `eventFromChainEvent()` reads back, which is what an
 * admin's `accept_as_settled` later settles from.
 */
export async function recordChainEvent(
  db: DbClient,
  e: SettlementEvent,
): Promise<{ row: ChainEvent; created: boolean }> {
  const key = { chainId: e.chainId, txHash: e.txHash, logIndex: e.logIndex };
  const existing = await db.chainEvent.findUnique({ where: { chainId_txHash_logIndex: key } });
  if (existing) return { row: existing, created: false };

  const isPayment = e.eventName === 'PaymentSettled';
  try {
    const row = await db.chainEvent.create({
      data: {
        ...key,
        contract: e.contract,
        eventName: e.eventName,
        blockNumber: e.blockNumber,
        blockTime: e.blockTime,
        ref: e.ref,
        args: {
          [isPayment ? 'payer' : 'sender']: e.from,
          [isPayment ? 'merchant' : 'recipient']: e.to,
          token: e.token,
          amount: e.amount.toString(),
          fee: e.fee.toString(),
          ...(e.batchRef ? { batchRef: e.batchRef } : {}),
        },
      },
    });
    return { row, created: true };
  } catch (error) {
    // Two workers recorded the same event at once: the loser reads the winner's row.
    const raced = await db.chainEvent.findUnique({ where: { chainId_txHash_logIndex: key } });
    if (raced) return { row: raced, created: false };
    throw error;
  }
}
