import { noopLogger, systemClock } from '../context';
import type { Ctx } from '../context';
import type { SyncDeps } from './run';

const noopJobs = { enqueue: async () => undefined };

/** The service context the sync (and the fast confirmation) runs under: the system actor, the chain port, no job queue. */
export function syncCtx(deps: SyncDeps): Ctx {
  return {
    db: deps.db,
    actor: { kind: 'system' },
    clock: deps.clock ?? systemClock,
    chain: deps.chainPort,
    logger: noopLogger,
    jobs: noopJobs,
  };
}
