import { writeIndexerHealth } from '@tidewire/core';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeHarness, createHarness } from '../../../test/harness';
import type { Harness } from '../../../test/harness';
import { GET } from './route';

// Every test runs on the TEST database through the harness (never DATABASE_URL).
let h: Harness;
beforeAll(async () => {
  h = createHarness();
  await h.db.indexerHealth.deleteMany({ where: { id: String(h.deps.chainId) } });
});
afterAll(async () => {
  await h.db.indexerHealth.deleteMany({ where: { id: String(h.deps.chainId) } });
  await closeHarness(h);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const indexerOf = async () =>
  ((await (await GET()).json()) as { indexer: Record<string, unknown> | null }).indexer;

describe('GET /api/health', () => {
  it('returns ok, the app version and a commit; no indexer report yet is null, not an error', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('GIT_COMMIT_SHA', 'abc1234');
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      version: '0.0.0',
      commit: 'abc1234',
      indexer: null,
    });
  });

  it('exposes nothing but ok, version, commit and the indexer numbers', async () => {
    const body = (await (await GET()).json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['commit', 'indexer', 'ok', 'version']);
  });

  it('shows lastBlock, head, lag and lastTickAt, and marks a silent worker stale', async () => {
    await writeIndexerHealth(h.db, {
      chainId: h.deps.chainId,
      lastBlock: 120n,
      head: 125n,
      now: h.clock.now(),
    });
    const fresh = await indexerOf();
    expect(fresh).toMatchObject({
      chainId: h.deps.chainId,
      lastBlock: '120',
      head: '125',
      lag: '5',
      stale: false,
      lastError: null,
    });
    expect(typeof fresh?.lastTickAt).toBe('string');

    h.clock.advance(5 * 60_000); // five minutes without a tick
    expect((await indexerOf())?.stale).toBe(true);
  });

  it('a failing tick records a short error without any URL', async () => {
    await writeIndexerHealth(h.db, {
      chainId: h.deps.chainId,
      lastBlock: 120n,
      head: 125n,
      now: h.clock.now(),
      error: 'HttpRequestError: request to <url> failed',
    });
    const lastError = (await indexerOf())?.lastError as string;
    expect(lastError).toContain('<url>');
    expect(lastError).not.toMatch(/https?:/);
  });
});
