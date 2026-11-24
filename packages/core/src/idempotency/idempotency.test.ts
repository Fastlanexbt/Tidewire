import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IdempotencyKeyReusedError, RequestInProgressError } from '../errors';
import { FakeClock } from '../testing';
import { canonicalJson, hashRequest, withIdempotency } from './index';

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

const scope = () => `org:test-${randomUUID()}`;
const opts = (s: string, key: string, requestHash: string, clock = new FakeClock()) => ({
  scope: s,
  key,
  requestHash,
  clock,
});

describe('canonicalJson / hashRequest (no database)', () => {
  it('is independent of key order and treats bigint as a string', () => {
    expect(canonicalJson({ b: 1, a: { d: 2n, c: [3, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[3,{"y":2,"z":1}],"d":"2"},"b":1}',
    );
    expect(hashRequest('post', '/v1/payouts', { a: 1, b: 2 })).toBe(
      hashRequest('POST', '/v1/payouts', { b: 2, a: 1 }),
    );
  });
  it('changes with the method, the path or the body', () => {
    const base = hashRequest('POST', '/v1/payouts', { amount: '1' });
    expect(hashRequest('PUT', '/v1/payouts', { amount: '1' })).not.toBe(base);
    expect(hashRequest('POST', '/v1/payments', { amount: '1' })).not.toBe(base);
    expect(hashRequest('POST', '/v1/payouts', { amount: '2' })).not.toBe(base);
    expect(hashRequest('POST', '/v1/payouts', undefined)).toBe(
      hashRequest('POST', '/v1/payouts', null),
    );
  });
});

describe.concurrent('withIdempotency', () => {
  it('first call runs the handler and stores the response; the same request is replayed WITHOUT running it again', async () => {
    const s = scope();
    const key = randomUUID();
    let runs = 0;
    const handler = async () => {
      runs += 1;
      return { code: 201, body: { id: 'pay_1', amount: '5' } };
    };
    const first = await withIdempotency(db, opts(s, key, 'h1'), handler);
    const second = await withIdempotency(db, opts(s, key, 'h1'), handler);
    expect(first).toEqual({ code: 201, body: { id: 'pay_1', amount: '5' }, replayed: false });
    expect(second).toEqual({ code: 201, body: { id: 'pay_1', amount: '5' }, replayed: true });
    expect(runs).toBe(1);
  });

  it('the same key with a DIFFERENT request is rejected (422), and the first result is untouched', async () => {
    const s = scope();
    const key = randomUUID();
    await withIdempotency(db, opts(s, key, 'h1'), async () => ({ code: 200, body: { ok: true } }));
    await expect(
      withIdempotency(db, opts(s, key, 'h2'), async () => ({ code: 200, body: { ok: false } })),
    ).rejects.toThrow(IdempotencyKeyReusedError);
    const again = await withIdempotency(db, opts(s, key, 'h1'), async () => ({
      code: 500,
      body: null,
    }));
    expect(again).toMatchObject({ code: 200, body: { ok: true }, replayed: true });
  });

  it('keys are per scope: the same key in another organization is independent', async () => {
    const key = randomUUID();
    const a = await withIdempotency(db, opts(scope(), key, 'h'), async () => ({
      code: 200,
      body: 'a',
    }));
    const b = await withIdempotency(db, opts(scope(), key, 'h'), async () => ({
      code: 200,
      body: 'b',
    }));
    expect([a.body, a.replayed, b.body, b.replayed]).toEqual(['a', false, 'b', false]);
  });

  it('a duplicate that arrives WHILE the first is running gets 409 request_in_progress, and the handler runs once', async () => {
    const s = scope();
    const key = randomUUID();
    let runs = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow = withIdempotency(db, opts(s, key, 'h'), async () => {
      runs += 1;
      await gate;
      return { code: 201, body: { done: true } };
    });
    // Wait until the first call has claimed the key and entered its handler.
    while (runs === 0) await new Promise((r) => setTimeout(r, 25));
    await expect(
      withIdempotency(db, opts(s, key, 'h'), async () => ({ code: 201, body: 'dup' })),
    ).rejects.toThrow(RequestInProgressError);
    release();
    expect(await slow).toMatchObject({ code: 201, replayed: false });
    expect(runs).toBe(1);
    // After completion the duplicate is replayed.
    expect(
      await withIdempotency(db, opts(s, key, 'h'), async () => ({ code: 0, body: null })),
    ).toMatchObject({ code: 201, body: { done: true }, replayed: true });
  });

  it('two simultaneous identical requests: exactly one runs the handler (the other gets 409 or the replay)', async () => {
    const s = scope();
    const key = randomUUID();
    let runs = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The winner's handler is held open until the LOSER has settled, so the outcome does not depend on
    // timing (a cold database connection can be slower than any fixed delay).
    const handler = async () => {
      runs += 1;
      await gate;
      return { code: 201, body: { n: runs } };
    };
    const call = () => {
      const p = withIdempotency(db, opts(s, key, 'h'), handler);
      p.then(release, release);
      return p;
    };
    const results = await Promise.allSettled([call(), call()]);
    expect(runs).toBe(1);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected');
    expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(RequestInProgressError);
  });

  it('a handler that THROWS releases the key: the client can retry, and the error is not cached', async () => {
    const s = scope();
    const key = randomUUID();
    await expect(
      withIdempotency(db, opts(s, key, 'h'), async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.idempotencyKey.count({ where: { scope: s, key } })).toBe(0);
    const retry = await withIdempotency(db, opts(s, key, 'h'), async () => ({
      code: 201,
      body: 'ok',
    }));
    expect(retry).toMatchObject({ code: 201, body: 'ok', replayed: false });
  });

  it('a crashed first attempt can be taken over once its lock expires (never before)', async () => {
    const s = scope();
    const key = randomUUID();
    const clock = new FakeClock();
    // Simulate a crash: the key is claimed with a lock, and no response is ever stored.
    await db.idempotencyKey.create({
      data: {
        scope: s,
        key,
        requestHash: 'h',
        lockedUntil: new Date(clock.now().getTime() + 30_000),
      },
    });
    await expect(
      withIdempotency(db, opts(s, key, 'h', clock), async () => ({ code: 201, body: 'x' })),
    ).rejects.toThrow(RequestInProgressError);
    clock.advance(29_000);
    await expect(
      withIdempotency(db, opts(s, key, 'h', clock), async () => ({ code: 201, body: 'x' })),
    ).rejects.toThrow(RequestInProgressError);
    clock.advance(2_000);
    const taken = await withIdempotency(db, opts(s, key, 'h', clock), async () => ({
      code: 201,
      body: 'recovered',
    }));
    expect(taken).toMatchObject({ code: 201, body: 'recovered', replayed: false });
    const row = await db.idempotencyKey.findFirstOrThrow({ where: { scope: s, key } });
    expect(row).toMatchObject({ responseCode: 201, lockedUntil: null });
  });

  it('a stored null body replays as null', async () => {
    const s = scope();
    const key = randomUUID();
    await withIdempotency(db, opts(s, key, 'h'), async () => ({ code: 204, body: undefined }));
    const replay = await withIdempotency(db, opts(s, key, 'h'), async () => ({
      code: 0,
      body: 'x',
    }));
    expect(replay).toMatchObject({ code: 204, replayed: true });
    expect(replay.body ?? null).toBeNull();
  });
});
