/* eslint-disable @typescript-eslint/no-explicit-any -- the helpers read loosely typed JSON from the real responses */
import { bigIntToDecimal } from '@tidewire/db';
import { randomAddress, randomTxHash } from '@tidewire/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET as history } from '@/app/api/v1/history/route';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import { call, closeHarness, createHarness } from './harness';
import type { Harness } from './harness';

/** GET /api/v1/history through the real route, session and tenant scoping. */

let h: Harness;
let me: Person;
let someoneElse: Person;
beforeAll(async () => {
  h = createHarness();
  [me, someoneElse] = await Promise.all([
    registerAndSignIn(h, 'INDIVIDUAL'),
    registerAndSignIn(h, 'INDIVIDUAL'),
  ]);
  const put = (orgId: string, direction: 'IN' | 'OUT', n: number, minutesAgo: number) =>
    h.db.payment.create({
      data: {
        organizationId: orgId,
        direction,
        kind: direction === 'IN' ? 'PAYMENT_LINK' : 'TRANSFER',
        status: 'COMPLETED',
        ref: randomTxHash(),
        chainId: 1990,
        tokenAddress: '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5',
        tokenSymbol: 'QUSDC',
        tokenDecimals: 6,
        quotedAmountUnits: bigIntToDecimal(BigInt(n) * 1_000_000n),
        amountUnits: bigIntToDecimal(BigInt(n) * 1_000_000n),
        feeUnits: bigIntToDecimal(0n),
        netUnits: bigIntToDecimal(BigInt(n) * 1_000_000n),
        feeBpsQuoted: 0,
        beneficiaryAddress: randomAddress(),
        txHash: randomTxHash(),
        createdAt: new Date(Date.now() - minutesAgo * 60_000),
      },
    });
  for (let i = 1; i <= 23; i++) await put(me.orgId, 'OUT', i, i);
  await put(me.orgId, 'IN', 50, 100);
  await put(someoneElse.orgId, 'OUT', 999, 1);
  await h.db.paymentLink.create({
    data: {
      organizationId: me.orgId,
      slug: `req${Date.now()}`,
      title: 'Logo design',
      amountUnits: bigIntToDecimal(25_000_000n),
      createdById: me.userId,
    },
  });
});
afterAll(async () => {
  await closeHarness(h);
});

describe('GET /api/v1/history', () => {
  it('needs a session', async () => {
    expect((await call(history, '/api/v1/history')).status).toBe(401);
  });

  it('returns the person’s own items, 20 a page, with a cursor for the rest', async () => {
    const first = await call(history, '/api/v1/history?filter=sent&limit=20', {
      cookie: me.cookie,
    });
    expect(first.status).toBe(200);
    expect(first.json.data).toHaveLength(20);
    expect(first.json.nextCursor).toEqual(expect.any(String));
    const row = first.json.data[0];
    expect(row).toMatchObject({
      type: 'SENT',
      status: 'COMPLETED',
      tokenSymbol: 'QUSDC',
      amount: { units: '1000000', display: '1.00' },
    });
    const second = await call(
      history,
      `/api/v1/history?filter=sent&limit=20&cursor=${encodeURIComponent(first.json.nextCursor)}`,
      { cookie: me.cookie },
    );
    expect(second.json.data).toHaveLength(3);
    expect(second.json.nextCursor).toBeNull();
    const keys = [...first.json.data, ...second.json.data].map((e: any) => e.key);
    expect(new Set(keys).size).toBe(23);
  });

  it('never shows another person’s payments', async () => {
    const mine = await call(history, '/api/v1/history?filter=all&limit=50', { cookie: me.cookie });
    const theirs = await call(history, '/api/v1/history?filter=all&limit=50', {
      cookie: someoneElse.cookie,
    });
    expect(mine.json.data.some((e: any) => e.amount.units === '999000000')).toBe(false);
    expect(theirs.json.data).toHaveLength(1);
    expect(theirs.json.data[0].amount.units).toBe('999000000');
  });

  it('filters: Received and Requests', async () => {
    const received = await call(history, '/api/v1/history?filter=received', { cookie: me.cookie });
    expect(received.json.data.map((e: any) => [e.type, e.amount.display])).toEqual([
      ['RECEIVED', '50.00'],
    ]);
    const requests = await call(history, '/api/v1/history?filter=requests', { cookie: me.cookie });
    expect(requests.json.data).toHaveLength(1);
    expect(requests.json.data[0]).toMatchObject({
      type: 'REQUEST',
      detail: 'Logo design',
      status: 'ACTIVE',
      txHash: null,
    });
  });

  it('rejects an unknown filter, a huge page and a malformed cursor (422, the API’s validation status)', async () => {
    for (const q of ['filter=everything', 'limit=500', 'limit=0', "cursor=1'--"]) {
      expect((await call(history, `/api/v1/history?${q}`, { cookie: me.cookie })).status, q).toBe(
        422,
      );
    }
  });
});
