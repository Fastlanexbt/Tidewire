import type { PrismaClient } from '@tidewire/db';
import { getPrisma } from '@tidewire/db/system';
import type { Actor, Ctx } from '../context';
import { noopLogger, systemClock } from '../context';

/**
 * The ONE sanctioned doorway from the web app to a database handle (`@tidewire/core/system`). ESLint forbids
 * importing `@tidewire/db/system` from `apps/web`, so application code reaches data through core services and
 * only these two things get the raw client:
 *   - `authDb()`: Better Auth's Prisma adapter, whose tables (user, session, account, verification) are not
 *     tenant data;
 *   - `serviceCtx()`: the service context the route toolkit builds for every request.
 * Nothing else should be added here without a reason.
 */

export function authDb(): PrismaClient {
  return getPrisma();
}

export interface CtxInput {
  actor: Actor;
  orgId?: string;
}

/** A service context on the shared database client (jobs arrive with the worker in M6; chain reads in M5). */
export function serviceCtx(
  input: CtxInput,
  db: PrismaClient = getPrisma(),
  /** The worker supplies the real chain reads and the real job queue. */
  overrides: Partial<Pick<Ctx, 'chain' | 'jobs' | 'clock' | 'logger'>> = {},
): Ctx {
  return {
    db,
    actor: input.actor,
    orgId: input.orgId,
    clock: systemClock,
    chain: { getBlockNumber: async () => 0n, getTransactionReceipt: async () => null },
    logger: noopLogger,
    jobs: { enqueue: async () => undefined },
    ...overrides,
  };
}
