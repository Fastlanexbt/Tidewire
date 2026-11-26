import { randomBytes } from 'node:crypto';
import { tidewireRouterAbi } from '@tidewire/chain';
import { batchGasLimit, createBatch, getBatch, reportBatchTx } from '@tidewire/core';
import { createTestDb } from '@tidewire/db/testing';
import type { PrismaClient } from '@tidewire/db';
import { getAddress } from 'viem';
import type { Hex } from 'viem';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { Indexer } from '../../src/indexer/indexer';
import { createWorld, newIndexer, waitFor } from './world';
import type { World } from './world';

/**
 * How fast the real indexer completes a 200-line batch (one block, 200 PayoutSettled events + BatchSettled) on the hosted
 * test database. By default it uses the BULK path and must finish in under 60 s. `E2E_BATCH_BEFORE=1` runs the same batch
 * through the old one-at-a-time path (about a quarter of an hour at this machine's database latency) to measure the
 * "before"; that run only prints the time and asserts nothing about speed.
 */

const BEFORE = process.env.E2E_BATCH_BEFORE === '1';
const LINES = Number(process.env.E2E_BATCH_LINES ?? 200);

let db: PrismaClient;
let world: World;
let live: Indexer;
beforeAll(async () => {
  db = createTestDb();
  world = await createWorld(inject('rpcUrl'), db);
  live = newIndexer(world, { bulkBatchLines: !BEFORE });
  live.start();
});
afterAll(async () => {
  await live.stop();
  await db.$disconnect();
});

describe(`(h) a ${LINES}-line batch through the indexer (${BEFORE ? 'BEFORE: one at a time' : 'AFTER: bulk'})`, () => {
  it(
    'every line and the batch COMPLETED; time from the report to done',
    { timeout: 3_000_000 },
    async () => {
      const rows = Array.from({ length: LINES }, (_, i) => ({
        name: `Speed Payee ${i + 1}`,
        wallet: getAddress(`0x${randomBytes(20).toString('hex')}`),
        amount: `${5 + (i % 40)}.25`,
      }));
      const created = await createBatch(
        world.ctx,
        { name: 'speed', fileName: 'speed.csv', rows },
        world.config,
      );
      const tx = created.tx;
      const hash = await world.sender.writeContract({
        address: world.router,
        abi: tidewireRouterAbi,
        functionName: 'batchPayout',
        args: [
          tx.batchRef as Hex,
          world.token,
          tx.refs as Hex[],
          tx.recipients as Hex[],
          tx.amounts,
        ],
        gas: batchGasLimit(LINES),
      });
      const receipt = await world.chain.waitForTransactionReceipt({ hash });
      expect(receipt.status).toBe('success');

      await db.$queryRawUnsafe('select 1');
      const t0 = Date.now();
      await db.$queryRawUnsafe('select 1');
      const roundTrip = Date.now() - t0;

      await reportBatchTx(world.ctx, created.batch.id, hash);
      const startedAt = Date.now();
      const done = await waitFor(
        'all lines and the batch COMPLETED',
        async () => {
          const b = await getBatch(world.ctx, created.batch.id);
          return b.status === 'COMPLETED' && b.lines.every((l) => l.status === 'COMPLETED')
            ? b
            : null;
        },
        2_900_000,
        1_000,
      );
      const seconds = (Date.now() - startedAt) / 1000;
      console.log(
        `(h) ${BEFORE ? 'BEFORE (one at a time)' : 'AFTER (bulk)'}: ${LINES} lines + the batch COMPLETED ${seconds.toFixed(1)} s after the report (database round trip ${roundTrip} ms, gas ${receipt.gasUsed})`,
      );
      expect(done.lines).toHaveLength(LINES);
      expect(
        await db.ledgerTransaction.count({
          where: { paymentId: { in: done.lines.map((l) => l.id) } },
        }),
      ).toBe(LINES);
      expect(await db.chainEvent.count({ where: { txHash: hash } })).toBe(LINES + 1);
      if (!BEFORE) expect(seconds).toBeLessThan(60);
    },
  );
});
