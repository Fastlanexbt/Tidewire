import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as pollPayment } from '@/app/api/v1/public/payments/[paymentId]/route';
import { call, closeHarness, createHarness } from './harness';
import type { Harness } from './harness';

/**
 * The public status poll asks for a short sync ONLY while a payment waits for the chain, and never lets the sync change
 * what the browser may claim: the answer is whatever the database says after the (indexer-driven) sync. The route runs
 * for real; the payment lookup is stubbed so the sequence of statuses is under the test's control.
 */

const { statuses } = vi.hoisted(() => ({ statuses: [] as string[] }));
vi.mock('@tidewire/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tidewire/core')>();
  return {
    ...real,
    getPublicPaymentStatus: vi.fn(async () => ({
      paymentId: 'pay_1',
      status: statuses.shift() ?? 'COMPLETED',
      txHash: `0x${'ab'.repeat(32)}`,
      amountUnits: 25_000_000n,
      feeUnits: 125_000n,
      netUnits: 24_875_000n,
      tokenSymbol: 'mQUSDC',
      chainId: 31337,
      failureCode: null,
    })),
  };
});

const PAYMENT = { paymentId: 'cmaaaaaaaaaaaaaaaaaaaaaaa' };
let h: Harness;
let syncCalls = 0;
beforeAll(() => {
  h = createHarness({
    syncForStatus: async () => {
      syncCalls += 1;
    },
  });
});
afterAll(() => closeHarness(h));
beforeEach(() => {
  syncCalls = 0;
  statuses.length = 0;
});

const poll = () => call(pollPayment, `/x?ref=0x${'cd'.repeat(32)}`, { params: PAYMENT });

describe('GET /api/v1/public/payments/{id} and the sync', () => {
  it('while the payment waits for the chain, one poll asks for one sync and answers with the status AFTER it', async () => {
    statuses.push('SETTLING', 'COMPLETED'); // before the sync, after the sync
    const r = await poll();
    expect(r.status).toBe(200);
    expect(syncCalls).toBe(1);
    expect(r.json.status).toBe('COMPLETED');
  });

  it('asks for a sync in AWAITING_FUNDING too (the payer may have signed before the browser reported it)', async () => {
    statuses.push('AWAITING_FUNDING', 'AWAITING_FUNDING');
    const r = await poll();
    expect(r.json.status).toBe('AWAITING_FUNDING');
    expect(syncCalls).toBe(1);
  });

  it('does not sync for a payment that is already final', async () => {
    for (const status of ['COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED', 'UNDER_REVIEW']) {
      statuses.push(status);
      const r = await poll();
      expect(r.json.status).toBe(status);
    }
    expect(syncCalls).toBe(0);
  });

  it('a sync that fails never fails the poll', async () => {
    const original = h.deps.syncForStatus;
    h.deps.syncForStatus = async () => {
      throw new Error('rpc down');
    };
    try {
      statuses.push('SETTLING', 'SETTLING');
      const r = await poll();
      expect(r.status).toBe(200);
      expect(r.json.status).toBe('SETTLING');
    } finally {
      h.deps.syncForStatus = original;
    }
  });

  it('without a sync hook (tests, local development with the local worker) the poll just reads the status', async () => {
    const original = h.deps.syncForStatus;
    delete h.deps.syncForStatus;
    try {
      statuses.push('SETTLING');
      expect((await poll()).json.status).toBe('SETTLING');
    } finally {
      h.deps.syncForStatus = original;
    }
  });
});
