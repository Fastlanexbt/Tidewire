import {
  createChainPort,
  createIndexerChain,
  createSyncClient,
  findDeployment,
} from '@tidewire/chain';
import {
  confirmBatchFromChain,
  confirmPaymentFromChain,
  syncIsOlderThan,
  syncOnce,
} from '@tidewire/core/sync';
import type {
  BatchConfirmation,
  PaymentConfirmation,
  SyncDeps,
  SyncResult,
  SyncTrigger,
} from '@tidewire/core/sync';
import { authDb } from '@tidewire/core/system';
import { after } from 'next/server';
import { webEnv } from '../env';

/**
 * The serverless payment sync (docs/DEPLOY.md). In production there is no always-on worker: `syncOnce` (in
 * @tidewire/core/sync, the same indexer code the local worker runs) is called from four places, each with its own budget:
 *
 *   /api/internal/sync   cron (once a day), the GitHub pinger (every 15 minutes) or an external scheduler: the big budget
 *   the status route     while a checkout waits for its payment: a few seconds, at most one sync per ~3 s in total
 *   signed-in pages      when the last good sync is older than 20 seconds: in the background, after the page is sent
 *   (tests and scripts   call `syncOnce` directly)
 */

export const SYNC_BUDGETS = {
  /**
   * The pinger, the daily cron and the admin button. 35 s of work leaves room, inside the function's 60 s, for the step
   * watchdog's grace (3 s) and the three closing writes (5 s each at most) that follow it.
   */
  internal: { maxBlocks: 100_000, maxMs: 35_000, minIntervalMs: 5_000 },
  /** A checkout or receipt waiting for confirmation: small and fast, and spaced out by the lease. */
  status: { maxBlocks: 5_000, maxMs: 6_000, minIntervalMs: 3_000, periodic: false },
  /** A signed-in page found the sync stale. */
  page: { maxBlocks: 20_000, maxMs: 20_000 },
} as const;

/**
 * A signed-in page triggers a background sync when the last good one is older than this. 20 seconds (was 60; founder decision
 * 29 Nov 2026): the GitHub pinger turned out to run only every 35 to 62 minutes, so page loads are what keeps the sync fresh.
 * It is cheap to call this often: the check is one indexed read of the `SyncLock` row, a sync that finds the chain unchanged
 * reads one block number and one `getLogs`, and the lease lets only one sync run at a time across every caller.
 */
export const PAGE_SYNC_STALE_MS = 20_000;

const log = (message: string, fields: Record<string, unknown> = {}) =>
  console.log(
    JSON.stringify({ level: 'info', time: new Date().toISOString(), msg: message, ...fields }),
  );

let cached: SyncDeps | null | undefined;
let override: SyncDeps | undefined;

/** The database, chain reads and router for this deployment; null when no router is recorded for the chain. */
export function getSyncDeps(): SyncDeps | null {
  if (override) return override;
  if (cached !== undefined) return cached;
  const { server } = webEnv();
  const deployment = findDeployment(server.CHAIN_ID);
  if (!deployment) {
    cached = null;
    return cached;
  }
  const client = createSyncClient({ CHAIN_ID: server.CHAIN_ID, QIE_RPC_URLS: server.QIE_RPC_URLS });
  cached = {
    db: authDb(),
    chainId: server.CHAIN_ID,
    routers: [{ address: deployment.router, startBlock: BigInt(deployment.deployBlock) }],
    chain: createIndexerChain(client),
    chainPort: createChainPort(client),
    confirmations: server.CONFIRMATIONS,
    maxRange: server.INDEXER_MAX_RANGE,
    log,
  };
  return cached;
}

/** Tests only: replaces the sync's dependencies (pass `undefined` to restore the defaults). */
export function overrideSyncDeps(deps: SyncDeps | undefined): void {
  if (process.env.NODE_ENV === 'production') throw new Error('overrideSyncDeps is for tests only');
  override = deps;
}

export type SyncBudget = {
  maxBlocks: number;
  maxMs: number;
  minIntervalMs?: number;
  periodic?: boolean;
};

/** Runs one sync now. Returns null when there is no router to read for this chain. */
export async function runSync(
  trigger: SyncTrigger,
  budget: SyncBudget,
): Promise<SyncResult | null> {
  const deps = getSyncDeps();
  if (!deps) return null;
  return syncOnce(deps, { trigger, ...budget });
}

/**
 * The fast confirmation (CLAUDE.md rule 4): look at one payment's (or batch's) reported transaction on the chain NOW and, once
 * it is `CONFIRMATIONS` blocks deep, apply its router events through the indexer's own entry point. The caller has already
 * authorized the request. Null when there is no router for this chain (nothing can be read).
 */
export async function confirmPaymentNow(paymentId: string): Promise<PaymentConfirmation | null> {
  const deps = getSyncDeps();
  return deps ? confirmPaymentFromChain(deps, paymentId) : null;
}

export async function confirmBatchNow(batchId: string): Promise<BatchConfirmation | null> {
  const deps = getSyncDeps();
  return deps ? confirmBatchFromChain(deps, batchId) : null;
}

/** For the public status route: a short sync that never throws and never holds the response for long. */
export async function syncForStatusPoll(): Promise<void> {
  try {
    await runSync('status', SYNC_BUDGETS.status);
  } catch (error) {
    log('sync.status_trigger_failed', { message: error instanceof Error ? error.name : 'error' });
  }
}

/**
 * For signed-in pages: after the response is sent (Next's `after`, which Vercel keeps the function alive for), sync if the
 * last good sync is older than PAGE_SYNC_STALE_MS (20 s). The page itself never waits for it.
 */
export function syncInBackgroundIfStale(): void {
  after(async () => {
    try {
      const deps = getSyncDeps();
      if (!deps) return;
      if (await syncIsOlderThan(deps.db, deps.chainId, new Date(), PAGE_SYNC_STALE_MS)) {
        await syncOnce(deps, { trigger: 'page', ...SYNC_BUDGETS.page });
      }
    } catch (error) {
      log('sync.page_trigger_failed', { message: error instanceof Error ? error.name : 'error' });
    }
  });
}
