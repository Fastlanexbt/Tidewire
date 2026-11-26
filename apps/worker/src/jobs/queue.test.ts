import type { Prisma, PrismaClient } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bossJobQueue, createBoss, startJobs } from './queue';
import { JOB_NAMES, SCHEDULES } from './handlers';
import type { PgBoss } from 'pg-boss';
import { makeCtx } from '@tidewire/core/testing';

/**
 * pg-boss against the TEST database, in its own schema so the real queue is never touched: transactional enqueue
 * (the outbox), singletonKey de-duplication, and that the worker registers every queue and cron schedule.
 */

const SCHEMA = 'pgboss_worker_test';
const url = () => {
  const value = process.env.TEST_DATABASE_URL;
  if (!value) throw new Error('TEST_DATABASE_URL is not set');
  return value;
};

let db: PrismaClient;
let boss: PgBoss;
/** Interactive transactions on a hosted database need more than Prisma's 5 s default. */
const inTx = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
  db.$transaction(fn, { timeout: 60_000, maxWait: 30_000 });
beforeAll(async () => {
  db = createTestDb();
  boss = createBoss({ connectionString: url(), schema: SCHEMA });
  boss.on('error', () => undefined);
  await boss.start();
  for (const name of [JOB_NAMES.notify, JOB_NAMES.reconcilePayment]) {
    await boss.createQueue(name, { policy: name === JOB_NAMES.notify ? 'short' : 'exclusive' });
  }
});
afterAll(async () => {
  await boss.stop({ graceful: false, timeout: 5000 });
  await db.$disconnect();
});

describe('the outbox: a job exists if and only if the state change committed', () => {
  // Unique keys: the queue's tables persist between runs of this test.
  const rolledBackKey = `rb-${uid()}`;
  const keptKey = `kept-${uid()}`;
  it('a committed transaction keeps its job, a rolled-back one leaves none', async () => {
    const queue = bossJobQueue(boss);
    let rolledBackId: string | null = null;
    await expect(
      inTx(async (tx) => {
        await queue.enqueue(tx, {
          name: JOB_NAMES.notify,
          data: { n: 'rolled back' },
          singletonKey: rolledBackKey,
        });
        // pg-boss does not return the id through the core interface; find it from inside the transaction.
        const rows = await tx.$queryRawUnsafe<{ id: string }[]>(
          `SELECT id FROM ${SCHEMA}.job WHERE name = $1 AND singleton_key = $2`,
          JOB_NAMES.notify,
          rolledBackKey,
        );
        rolledBackId = rows[0]?.id ?? null;
        expect(rolledBackId).not.toBeNull(); // visible inside the transaction
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await boss.getJobById(JOB_NAMES.notify, rolledBackId!)).toBeNull();

    await inTx(async (tx) => {
      await queue.enqueue(tx, {
        name: JOB_NAMES.notify,
        data: { n: 'kept' },
        singletonKey: keptKey,
      });
    });
    const kept = await db.$queryRawUnsafe<{ n: bigint }[]>(
      `SELECT count(*)::bigint AS n FROM ${SCHEMA}.job WHERE name = $1 AND singleton_key = $2`,
      JOB_NAMES.notify,
      keptKey,
    );
    expect(kept[0]?.n).toBe(1n);
  });
});

describe('singletonKey: one queued job per entity', () => {
  const run = uid(); // the queue's tables persist between runs of this test
  it('a second reconcile job for the same payment is not queued while the first waits', async () => {
    const first = await boss.send(
      JOB_NAMES.reconcilePayment,
      { paymentId: 'p1' },
      { singletonKey: `reconcile:${run}-p1` },
    );
    const again = await boss.send(
      JOB_NAMES.reconcilePayment,
      { paymentId: 'p1' },
      { singletonKey: `reconcile:${run}-p1` },
    );
    const other = await boss.send(
      JOB_NAMES.reconcilePayment,
      { paymentId: 'p2' },
      { singletonKey: `reconcile:${run}-p2` },
    );
    expect(first).not.toBeNull();
    expect(again).toBeNull();
    expect(other).not.toBeNull();
  });
});

describe('startJobs', () => {
  it('creates every queue, schedules every recurring job, and stops cleanly', async () => {
    const lines: string[] = [];
    const base = makeCtx(db, { kind: 'system' }).ctx;
    const jobs = await startJobs(
      { connectionString: url(), schema: SCHEMA },
      { ctxFor: () => base, log: (m) => void lines.push(m) },
      (m) => void lines.push(m),
    );
    try {
      const schedules = await jobs.boss.getSchedules();
      const scheduled = schedules.map((s) => s.name).sort();
      expect(scheduled).toEqual(Object.keys(SCHEDULES).sort());
      expect(schedules.find((s) => s.name === JOB_NAMES.expireIntents)?.cron).toBe('* * * * *');
      const queues = (await jobs.boss.getQueues()).map((q) => q.name);
      for (const name of [
        ...Object.keys(SCHEDULES),
        JOB_NAMES.reconcilePayment,
        JOB_NAMES.notify,
      ]) {
        expect(queues).toContain(name);
      }
      expect(lines).toContain('jobs.started');
    } finally {
      await jobs.stop();
    }
  });
});
