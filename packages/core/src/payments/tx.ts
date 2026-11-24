import type { DbClient, EventSource, Prisma } from '@tidewire/db';
import type { Actor } from '../context';

/**
 * Runs `fn` in an interactive transaction, or directly when `db` already IS a transaction (so services can
 * be composed: an outer transaction owns the commit). Timeouts allow for a hosted database's round trips.
 */
export async function runInTransaction<T>(
  db: DbClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if ('$transaction' in db) {
    return db.$transaction(fn, { maxWait: 10_000, timeout: 60_000 });
  }
  return fn(db);
}

/** The PaymentEvent.source recorded for an actor (a public payer is recorded as USER with data.public). */
export function eventSourceFor(actor: Actor): EventSource {
  switch (actor.kind) {
    case 'user':
    case 'public':
      return 'USER';
    case 'admin':
      return 'ADMIN';
    case 'indexer':
      return 'INDEXER';
    case 'reconciler':
      return 'RECONCILER';
    case 'provider':
      return 'PROVIDER';
    case 'system':
      return 'SYSTEM';
  }
}
