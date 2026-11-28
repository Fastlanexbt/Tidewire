import { writeIndexerHealth } from '@tidewire/core';
import { STALE_AFTER_MS } from '@tidewire/core/sync';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeHarness, createHarness } from '../../../test/harness';
import type { Harness } from '../../../test/harness';
import { GET } from './route';

// Every test runs on the TEST database through the harness (never DATABASE_URL).
let h: Harness;
const wipe = async () => {
  await h.db.indexerHealth.deleteMany({ where: { id: String(h.deps.chainId) } });
  await h.db.syncLock.deleteMany({ where: { id: String(h.deps.chainId) } });
  await h.db.syncRun.deleteMany({ where: { chainId: h.deps.chainId } });
};
beforeAll(async () => {
  h = createHarness();
});
beforeEach(wipe);
afterAll(async () => {
  await wipe();
  await closeHarness(h);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Indexer = Record<string, unknown>;
const bodyOf = async () =>
  (await (await GET()).json()) as {
    ok: boolean;
    commit: string;
    database: { reachable: boolean };
    indexer: Indexer | null;
    stale: boolean;
  };

describe('GET /api/health', () => {
  it('returns ok, the database state and a short commit; no sync yet is null and stale, not an error', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('GIT_COMMIT_SHA', 'abc1234');
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, commit: 'abc1234', database: { reachable: true } });
    expect(body.indexer).toMatchObject({
      cursorBlock: null,
      headBlock: null,
      lastSuccessfulSyncAt: null,
      stale: true,
    });
    expect(body.stale).toBe(true);
  });

  it('exposes nothing but ok, commit, database, indexer and stale (no versions, no environment)', async () => {
    const body = await bodyOf();
    expect(Object.keys(body).sort()).toEqual(['commit', 'database', 'indexer', 'ok', 'stale']);
    expect(JSON.stringify(body)).not.toMatch(/postgres|https?:|secret|version/i);
    expect(body.commit.length).toBeLessThanOrEqual(12);
  });

  it('shows the cursor, the head, the lag and the last successful sync, and goes stale when the sync goes quiet', async () => {
    await writeIndexerHealth(h.db, {
      chainId: h.deps.chainId,
      lastBlock: 120n,
      head: 125n,
      now: h.clock.now(),
    });
    await h.db.syncLock.create({
      data: { id: String(h.deps.chainId), lastOkAt: h.clock.now(), lastFinishedAt: h.clock.now() },
    });
    const fresh = await bodyOf();
    expect(fresh.indexer).toMatchObject({
      cursorBlock: '120',
      headBlock: '125',
      lag: '5',
      ageSeconds: 0,
      stale: false,
      lastError: null,
    });
    expect(typeof fresh.indexer?.lastSuccessfulSyncAt).toBe('string');
    expect(fresh.stale).toBe(false);

    h.clock.advance(STALE_AFTER_MS + 60_000); // longer than the pinger and the daily cron are allowed to be late
    const old = await bodyOf();
    expect(old.indexer?.stale).toBe(true);
    expect(old.stale).toBe(true);
  });

  it('a long lag is stale even when the last sync was recent', async () => {
    await writeIndexerHealth(h.db, {
      chainId: h.deps.chainId,
      lastBlock: 100n,
      head: 100_000n,
      now: h.clock.now(),
    });
    await h.db.syncLock.create({ data: { id: String(h.deps.chainId), lastOkAt: h.clock.now() } });
    expect((await bodyOf()).stale).toBe(true);
  });

  it('shows the latest sync run, and a failing run records a short error without any URL', async () => {
    await writeIndexerHealth(h.db, {
      chainId: h.deps.chainId,
      lastBlock: 120n,
      head: 125n,
      now: h.clock.now(),
      error: 'HttpRequestError: request to <url> failed',
    });
    await h.db.syncRun.create({
      data: {
        chainId: h.deps.chainId,
        trigger: 'pinger',
        startedAt: h.clock.now(),
        durationMs: 840,
        ok: false,
        error: 'HttpRequestError: request to <url> failed',
      },
    });
    const body = await bodyOf();
    expect(body.indexer?.lastRun).toMatchObject({ trigger: 'pinger', ok: false, durationMs: 840 });
    const lastError = body.indexer?.lastError as string;
    expect(lastError).toContain('<url>');
    expect(lastError).not.toMatch(/https?:/);
  });
});
