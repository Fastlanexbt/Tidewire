import type { Ctx, JobQueue } from '@tidewire/core';
import type { DbClient } from '@tidewire/db';
import { PgBoss } from 'pg-boss';
import type { Logger } from '../logger';
import {
  JOB_NAMES,
  reconcileOne,
  reconcileSweep,
  runExpireIntents,
  runExpireLinks,
  runIdempotencyGc,
  runInvoiceOverdue,
  SCHEDULES,
} from './handlers';
import type { HandlerDeps } from './handlers';

/**
 * pg-boss, the job queue that lives in Postgres (no Redis). The worker owns it: it installs the `pgboss` schema,
 * runs the handlers and the cron schedules, and gives the domain core a `JobQueue` whose `enqueue` writes the job in
 * the SAME database transaction as the state change that caused it (the outbox pattern: a job exists if and only if
 * that transaction committed). Per-entity jobs carry a singletonKey and their queue uses the `exclusive` policy, so
 * there is at most one queued-or-running job per entity.
 */

export interface PgBossOptions {
  connectionString: string;
  /** Postgres schema pg-boss installs into. Tests use their own so they never touch the real queue. */
  schema?: string;
}

/** Lets pg-boss run its SQL on a Prisma client or transaction (so `send` joins the caller's transaction). */
export function prismaExecutor(db: DbClient): {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
} {
  return {
    async executeSql(text: string, values: unknown[] = []) {
      const rows = (await (
        db as unknown as {
          $queryRawUnsafe(query: string, ...params: unknown[]): Promise<unknown[]>;
        }
      ).$queryRawUnsafe(text, ...values)) as Record<string, unknown>[];
      return { rows: Array.isArray(rows) ? rows : [] };
    },
  };
}

export function createBoss(options: PgBossOptions): PgBoss {
  return new PgBoss({
    connectionString: options.connectionString,
    schema: options.schema ?? 'pgboss',
    application_name: 'tidewire-worker',
    max: 5,
    // A hosted database that auto-suspended needs a moment to wake.
    connectionTimeoutMillis: 30_000,
  });
}

/** `enqueue` for the domain core, bound to one boss. */
export function bossJobQueue(boss: PgBoss): JobQueue {
  return {
    async enqueue(db, job) {
      await boss.send(job.name, job.data, {
        singletonKey: job.singletonKey,
        startAfter: job.startAfterSeconds,
        db: prismaExecutor(db),
      });
    },
  };
}

/** Queues that exist: one policy each. `notify` has no consumer until notifications are built (after the hackathon). */
const QUEUES: { name: string; policy: 'exclusive' | 'short' | 'standard' }[] = [
  { name: JOB_NAMES.reconcilePayment, policy: 'exclusive' },
  { name: JOB_NAMES.notify, policy: 'short' },
  ...Object.keys(SCHEDULES).map((name) => ({ name, policy: 'exclusive' as const })),
];

export interface RunningJobs {
  boss: PgBoss;
  queue: JobQueue;
  stop(): Promise<void>;
}

export async function startJobs(
  options: PgBossOptions,
  deps: Omit<HandlerDeps, 'enqueue' | 'ctx'> & { ctxFor(queue: JobQueue): Ctx },
  log: Logger,
): Promise<RunningJobs> {
  const boss = createBoss(options);
  boss.on('error', (error) =>
    log('jobs.error', { message: String(error?.message ?? error).slice(0, 300) }),
  );
  await boss.start();

  for (const q of QUEUES) await boss.createQueue(q.name, { policy: q.policy });

  const queue = bossJobQueue(boss);
  const handlerDeps: HandlerDeps = {
    ...deps,
    ctx: deps.ctxFor(queue),
    enqueue: async (name, data, singletonKey) => {
      await boss.send(name, data, { singletonKey });
    },
  };

  await boss.work(JOB_NAMES.reconcileSweep, async () => void (await reconcileSweep(handlerDeps)));
  await boss.work<{ paymentId: string }>(JOB_NAMES.reconcilePayment, async (jobs) => {
    for (const job of jobs) await reconcileOne(handlerDeps, job.data.paymentId);
  });
  await boss.work(JOB_NAMES.expireIntents, async () => void (await runExpireIntents(handlerDeps)));
  await boss.work(JOB_NAMES.expireLinks, async () => void (await runExpireLinks(handlerDeps)));
  await boss.work(
    JOB_NAMES.invoiceOverdue,
    async () => void (await runInvoiceOverdue(handlerDeps)),
  );
  await boss.work(JOB_NAMES.idempotencyGc, async () => void (await runIdempotencyGc(handlerDeps)));
  // The outbox is written (a job exists iff the state change committed); the consumer is notifications (M11).
  await boss.work(JOB_NAMES.notify, async () => undefined);

  for (const [name, cron] of Object.entries(SCHEDULES)) await boss.schedule(name, cron);

  log('jobs.started', { queues: QUEUES.length, schedules: Object.keys(SCHEDULES).length });
  return {
    boss,
    queue,
    stop: async () => {
      await boss.stop({ graceful: true, timeout: 10_000 });
    },
  };
}
