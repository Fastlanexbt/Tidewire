import { findDeployment } from '@tidewire/chain';
import type { WorkerEnv } from '@tidewire/config';
import { noopLogger } from '@tidewire/core';
import type { JobQueue } from '@tidewire/core';
import { authDb, serviceCtx } from '@tidewire/core/system';
import { createChainPort, createClient, createIndexerChain } from './chain';
import { Indexer } from './indexer/indexer';
import { startJobs } from './jobs/queue';
import type { RunningJobs } from './jobs/queue';
import { jsonLogger } from './logger';
import type { Logger } from './logger';

export type { LogFields, Logger } from './logger';
export { jsonLogger } from './logger';

export interface RunningWorker {
  stop(): Promise<void>;
  indexer: Indexer | null;
  jobs: RunningJobs | null;
}

export interface WorkerOptions {
  log?: Logger;
  heartbeatMs?: number;
  /** Set false to run without the chain indexer (tests). */
  indexer?: boolean;
  /** Set false to run without pg-boss (tests). */
  jobs?: boolean;
}

/**
 * The worker process (SYSTEM_ARCHITECTURE.md §6 and ADR-001): the chain indexer plus the pg-boss jobs. It shares
 * the Postgres database and the domain core with the web app and holds no key: it only READS the chain.
 */
export async function startWorker(
  env: WorkerEnv,
  options: WorkerOptions = {},
): Promise<RunningWorker> {
  const log = options.log ?? jsonLogger;
  log('worker.started', {
    chainId: env.CHAIN_ID,
    nodeEnv: env.NODE_ENV,
    rpcEndpoints: env.QIE_RPC_URLS.length,
    confirmations: env.CONFIRMATIONS,
    indexerMaxRange: env.INDEXER_MAX_RANGE,
    indexerPollMs: env.INDEXER_POLL_MS,
  });
  const heartbeat = setInterval(() => log('worker.heartbeat'), options.heartbeatMs ?? 30_000);

  let indexer: Indexer | null = null;
  let jobs: RunningJobs | null = null;
  const wantIndexer = options.indexer !== false;
  const wantJobs = options.jobs !== false;

  if (wantIndexer || wantJobs) {
    const db = authDb();
    const client = createClient(env);
    const chain = createChainPort(client);
    const ctxWith = (queue?: JobQueue) =>
      serviceCtx({ actor: { kind: 'system' } }, db, {
        chain,
        logger: noopLogger,
        ...(queue ? { jobs: queue } : {}),
      });

    if (wantJobs) {
      jobs = await startJobs(
        { connectionString: env.DATABASE_URL },
        { ctxFor: (queue) => ctxWith(queue), log },
        log,
      );
    }

    if (wantIndexer) {
      const deployment = findDeployment(env.CHAIN_ID);
      if (!deployment) {
        log('indexer.no_deployment', {
          chainId: env.CHAIN_ID,
          note: 'no TidewireRouter is recorded for this chain yet (see docs/BLOCKCHAIN_ARCHITECTURE.md §6); the indexer is not running',
        });
      } else {
        indexer = new Indexer(
          {
            chainId: env.CHAIN_ID,
            routers: [{ address: deployment.router, startBlock: BigInt(deployment.deployBlock) }],
            confirmations: env.CONFIRMATIONS,
            maxRange: env.INDEXER_MAX_RANGE,
            pollMs: env.INDEXER_POLL_MS,
          },
          { db, chain: createIndexerChain(client), ctx: ctxWith(jobs?.queue), log },
        );
        indexer.start();
        log('indexer.started', {
          router: deployment.router,
          fromBlock: deployment.deployBlock,
          confirmations: env.CONFIRMATIONS,
        });
      }
    }
  }

  return {
    indexer,
    jobs,
    async stop() {
      clearInterval(heartbeat);
      await indexer?.stop();
      await jobs?.stop();
      log('worker.stopped');
    },
  };
}
