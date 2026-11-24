import type { DbClient } from '@tidewire/db';
import { eventFromChainEvent } from './types';
import type { SettlementEvent } from './types';

/**
 * accept_as_settled needs a stored ChainEvent for the payment's ref (PAYMENT_ENGINE.md §3.5). If several
 * exist (for example a dust front-run plus the real payment) the admin must say which one, by id.
 * Returns the event, or a failure code string.
 */
export async function loadChainEventForRef(
  db: DbClient,
  ref: string,
  chainEventId: string | undefined,
): Promise<SettlementEvent | string> {
  const rows = await db.chainEvent.findMany({
    where: {
      ref: { equals: ref, mode: 'insensitive' },
      eventName: { in: ['PaymentSettled', 'PayoutSettled'] },
      ...(chainEventId ? { id: chainEventId } : {}),
    },
    orderBy: [{ blockNumber: 'asc' }, { logIndex: 'asc' }],
  });
  if (rows.length === 0) return 'chain_event_not_found';
  if (rows.length > 1) return 'chain_event_ambiguous';
  const [row] = rows;
  return row ? eventFromChainEvent(row) : 'chain_event_not_found';
}
