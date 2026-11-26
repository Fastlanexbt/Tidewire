import { randomBytes } from 'node:crypto';
import { tidewireRouterAbi } from '@tidewire/chain';
import {
  batchGasLimit,
  batchTxParams,
  createBatch,
  getBatch,
  reportBatchTx,
  validateBatch,
} from '@tidewire/core';
import { createTestDb } from '@tidewire/db/testing';
import type { PrismaClient } from '@tidewire/db';
import { getAddress } from 'viem';
import type { Hex } from 'viem';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { Indexer } from '../../src/indexer/indexer';
import { createWorld, newIndexer, usd, waitFor } from './world';
import type { World } from './world';

/**
 * M9 END-TO-END on the local Hardhat node: a 25-row file with 3 invalid rows is refused row by row; the fixed file pays
 * all 25 in ONE transaction and the real indexer completes every line (from its own PayoutSettled event) and the batch
 * (from BatchSettled); and a 200-line batch succeeds on chain (gas recorded).
 */

let db: PrismaClient;
let world: World;
let live: Indexer;

beforeAll(async () => {
  db = createTestDb();
  world = await createWorld(inject('rpcUrl'), db);
  live = newIndexer(world);
  live.start();
});
afterAll(async () => {
  await live.stop();
  await db.$disconnect();
});

const address = () => getAddress(`0x${randomBytes(20).toString('hex')}`);

const csv = (rows: string[][]) =>
  ['name,email,wallet,amount,reference', ...rows.map((r) => r.join(','))].join('\n');

describe('(f) a 25-row batch: errors, one transaction, 25 COMPLETED lines and a COMPLETED batch', () => {
  it('a file with 3 invalid rows shows the errors; the fixed file pays all 25 in one transaction', async () => {
    const wallets = Array.from({ length: 25 }, address);
    wallets[0] = world.recipientAddress; // an existing recipient is matched, not duplicated
    const row = (i: number, over: Partial<Record<'name' | 'wallet' | 'amount', string>> = {}) => [
      over.name ?? `Payee ${i + 1}`,
      `payee${i + 1}@example.com`,
      over.wallet ?? (wallets[i] as string),
      over.amount ?? `${10 + i}.50`,
      `Ref ${i + 1}`,
    ];

    // 1. The file as first uploaded: a bad address, seven decimals, a repeated wallet.
    const broken = Array.from({ length: 25 }, (_, i) => row(i));
    broken[4] = row(4, { wallet: '0x123' });
    broken[9] = row(9, { amount: '5.1234567' });
    broken[14] = row(14, { wallet: wallets[3] as string });
    const first = await validateBatch(world.ctx, csv(broken), 31337);
    expect(first.rows).toHaveLength(25);
    expect(first.errorCount).toBe(3);
    expect(
      first.rows.filter((r) => r.errors.length > 0).map((r) => [r.row, r.errors[0]?.code]),
    ).toEqual([
      [6, 'invalid_address'],
      [11, 'amount_too_many_decimals'],
      [16, 'duplicate_wallet'],
    ]);

    // 2. The fixed file: all 25 valid.
    const fixed = Array.from({ length: 25 }, (_, i) => row(i));
    const ok = await validateBatch(world.ctx, csv(fixed), 31337);
    expect(ok.errorCount).toBe(0);
    expect(ok.validCount).toBe(25);

    // 3. Create (the server checks every row again) → exact totals → ONE transaction from the linked wallet.
    const created = await createBatch(
      world.ctx,
      {
        name: 'E2E batch',
        fileName: 'fixed.csv',
        rows: fixed.map(([name, email, wallet, amount, reference]) => ({
          name: name as string,
          email,
          wallet: wallet as string,
          amount: amount as string,
          reference,
        })),
      },
      world.config,
    );
    expect(created.lines).toHaveLength(25);
    const tx = created.tx;
    const total = tx.amounts.reduce((a, b) => a + b, 0n);
    expect(tx.totalUnits).toBe(total);
    expect(tx.senderPaysUnits).toBe(total + tx.feeUnits);
    expect(
      await db.recipient.count({
        where: { organizationId: world.org.orgId, createdFromBatch: true },
      }),
    ).toBe(24);

    const hash = await world.sender.writeContract({
      address: world.router,
      abi: tidewireRouterAbi,
      functionName: 'batchPayout',
      args: [tx.batchRef as Hex, world.token, tx.refs as Hex[], tx.recipients as Hex[], tx.amounts],
    });
    const receipt = await world.chain.waitForTransactionReceipt({ hash });
    expect(receipt.status).toBe('success');
    console.log(`(f) batchPayout(25): gas ${receipt.gasUsed} in ONE transaction ${hash}`);

    // The browser reports it: every line moves to SETTLING together (the hint only).
    const reported = await reportBatchTx(world.ctx, created.batch.id, hash);
    expect(reported.txHash).toBe(hash);

    // 4. The indexer completes each line from its own event, then the batch from BatchSettled.
    const startedAt = Date.now();
    const done = await waitFor(
      'all 25 lines and the batch COMPLETED',
      async () => {
        const b = await getBatch(world.ctx, created.batch.id);
        return b.status === 'COMPLETED' && b.lines.every((l) => l.status === 'COMPLETED')
          ? b
          : null;
      },
      500_000,
      2_000,
    );
    console.log(
      `(f) 25 lines + the batch COMPLETED ${((Date.now() - startedAt) / 1000).toFixed(0)} s after the report`,
    );
    expect(done.lines).toHaveLength(25);
    expect(done.txHash).toBe(hash);
    expect(done.lines.every((l) => l.txHash === hash)).toBe(true);
    expect(done.settledAt).not.toBeNull();

    // One ChainEvent per line plus the BatchSettled; one balanced ledger transaction per line.
    const refs = created.lines.map((l) => l.ref);
    expect(await db.chainEvent.count({ where: { ref: { in: refs } } })).toBe(25);
    expect(
      await db.chainEvent.count({ where: { ref: created.batch.ref, eventName: 'BatchSettled' } }),
    ).toBe(1);
    expect(
      await db.ledgerTransaction.count({
        where: { paymentId: { in: created.lines.map((l) => l.id) } },
      }),
    ).toBe(25);
    // Every line has its own SETTLING and COMPLETED event, in order.
    const events = await db.paymentEvent.findMany({
      where: { paymentId: created.lines[0]?.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.toStatus)).toEqual([
      'AWAITING_FUNDING',
      'SETTLING',
      'SETTLED_ON_CHAIN',
      'COMPLETED',
    ]);
    // The stored call is exactly what was sent (a reload shows the same values).
    expect(batchTxParams(created.batch, created.lines, world.config).refs).toEqual(tx.refs);
  });
});

describe('(g) a 200-line batch succeeds on the node (gas recorded)', () => {
  it('batchPayout(200) in one transaction, from the sender, with 200 new recipients', async () => {
    const n = 200;
    const refs = Array.from({ length: n }, () => `0x${randomBytes(32).toString('hex')}` as Hex);
    const recipients = Array.from({ length: n }, () => address());
    const amounts = Array.from({ length: n }, (_, i) => usd(1) + BigInt(i));
    const batchRef = `0x${randomBytes(32).toString('hex')}` as Hex;
    const hash = await world.sender.writeContract({
      address: world.router,
      abi: tidewireRouterAbi,
      functionName: 'batchPayout',
      args: [batchRef, world.token, refs, recipients, amounts],
      gas: batchGasLimit(n), // the node's own estimate for 200 lines is above its per-transaction cap
    });
    const receipt = await world.chain.waitForTransactionReceipt({ hash });
    expect(receipt.status).toBe('success');
    console.log(
      `(g) batchPayout(200): gas ${receipt.gasUsed} (${receipt.gasUsed / BigInt(n)} per line) in ONE transaction`,
    );
    expect(receipt.gasUsed).toBeLessThan(30_000_000n);
  });
});
