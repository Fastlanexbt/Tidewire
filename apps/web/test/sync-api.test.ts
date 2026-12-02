import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncDeps } from '@tidewire/core/sync';
import { createTestDb } from '@tidewire/db/testing';
import type { PrismaClient } from '@tidewire/db';
import { bearerOf, secretsMatch } from '@/lib/sync/auth';

// `after` only exists inside a request; here the route is called directly, so the callbacks are collected and awaited.
const background = vi.hoisted(() => ({ pending: [] as Promise<unknown>[] }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (work: () => Promise<unknown>) => void background.pending.push(Promise.resolve(work())),
}));
const settleBackground = async () => {
  await Promise.all(background.pending.splice(0));
};

/**
 * /api/internal/sync (the pinger, the daily cron and any external scheduler call it): only the secret gets in, a call with
 * the secret answers 200 AT ONCE and runs `syncOnce` after the response (its outcome is the `SyncRun` row), and the
 * production boot refuses a build that is not fit for mainnet. The route runs for real on the TEST database with a fake
 * chain, under its own chain id.
 */

const CHAIN = 424244;
const SECRET = 'cron-secret-for-tests-'.padEnd(48, 'Z9');
const BASE_ENV = {
  DATABASE_URL: 'postgresql://user:pw@db.example.test/tidewire_dev',
  BETTER_AUTH_SECRET: 'b'.repeat(40),
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  APP_URL: 'http://localhost:3000',
  CHAIN_ID: '31337',
  NEXT_PUBLIC_CHAIN_ID: '31337',
  NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
  NODE_ENV: 'test',
} as const;

let db: PrismaClient;
const wipe = async () => {
  await db.syncLock.deleteMany({ where: { id: String(CHAIN) } });
  await db.syncRun.deleteMany({ where: { chainId: CHAIN } });
  await db.indexerHealth.deleteMany({ where: { id: String(CHAIN) } });
  await db.chainCursor.deleteMany({ where: { chainId: CHAIN } });
};

function fakeDeps(head = 100n): SyncDeps {
  return {
    db,
    chainId: CHAIN,
    routers: [{ address: `0x${'22'.repeat(20)}`, startBlock: 10n }],
    chain: {
      getBlockNumber: async () => head,
      getRouterLogs: async () => [],
      getBlockTime: async () => new Date(0),
    },
    chainPort: { getBlockNumber: async () => head, getTransactionReceipt: async () => null },
    confirmations: 3,
    maxRange: 2000,
  };
}

/** A fresh copy of the route and the sync module (they share webEnv's cached parse), under `env`. */
async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries({ ...BASE_ENV, ...env })) vi.stubEnv(k, v);
  const route = await import('@/app/api/internal/sync/route');
  const sync = await import('@/lib/sync');
  sync.overrideSyncDeps(fakeDeps());
  return { route, sync };
}

const request = (method: string, headers: Record<string, string> = {}) =>
  new Request('http://localhost:3000/api/internal/sync', { method, headers });

beforeEach(async () => {
  vi.unstubAllEnvs();
  db ??= createTestDb();
  await wipe();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await wipe();
});

describe('the secret helpers', () => {
  it('compares in constant time and only accepts an exact match', () => {
    expect(secretsMatch('abc', 'abc')).toBe(true);
    expect(secretsMatch('abc', 'abd')).toBe(false);
    expect(secretsMatch('abc', 'abcd')).toBe(false);
    expect(secretsMatch('', 'abc')).toBe(false);
  });

  it('reads only a well-formed bearer header', () => {
    expect(bearerOf('Bearer s3cret')).toBe('s3cret');
    expect(bearerOf('bearer s3cret')).toBeNull();
    expect(bearerOf('Basic s3cret')).toBeNull();
    expect(bearerOf('Bearer')).toBeNull();
    expect(bearerOf(null)).toBeNull();
  });
});

describe('GET and POST /api/internal/sync', () => {
  it('is not available at all until CRON_SECRET is configured (503, never open)', async () => {
    const { route } = await load({});
    for (const method of ['GET', 'POST'] as const) {
      const res = await route[method](request(method, { authorization: `Bearer ${SECRET}` }));
      expect(res.status).toBe(503);
    }
    expect(await db.syncRun.count({ where: { chainId: CHAIN } })).toBe(0);
  });

  it('refuses a missing, wrong or malformed secret with 401 and runs nothing', async () => {
    const { route } = await load({ CRON_SECRET: SECRET });
    const attempts: Record<string, string>[] = [
      {},
      { authorization: 'Bearer wrong' },
      { authorization: SECRET },
      { authorization: `Basic ${SECRET}` },
      { authorization: `Bearer ${SECRET}x` },
      { 'x-cron-secret': SECRET },
    ];
    for (const headers of attempts) {
      for (const method of ['GET', 'POST'] as const) {
        const res = await route[method](request(method, headers));
        expect(res.status, JSON.stringify(headers)).toBe(401);
        expect(await res.json()).toEqual({ error: 'unauthorized' });
      }
    }
    // The secret is not accepted in the URL either.
    const viaQuery = await route.GET(
      new Request(`http://localhost:3000/api/internal/sync?secret=${SECRET}`),
    );
    expect(viaQuery.status).toBe(401);
    expect(await db.syncRun.count({ where: { chainId: CHAIN } })).toBe(0);
    expect(await db.chainCursor.count({ where: { chainId: CHAIN } })).toBe(0);
  });

  it('with the secret it answers 200 at once, then runs the sync and records the run with its label', async () => {
    const { route } = await load({ CRON_SECRET: SECRET });
    const res = await route.GET(
      request('GET', { authorization: `Bearer ${SECRET}`, 'x-sync-trigger': 'pinger' }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toEqual({ ok: true, accepted: true, trigger: 'pinger' });
    expect(JSON.stringify(body)).not.toContain(SECRET);
    await settleBackground();
    const run = await db.syncRun.findFirstOrThrow({ where: { chainId: CHAIN } });
    expect(run).toMatchObject({ trigger: 'pinger', ok: true, headBlock: 100n, cursorBlock: 97n });
  });

  it('answers before a slow sync has finished (a scheduler that gives up after 30 s must get its 200)', async () => {
    const { route, sync } = await load({ CRON_SECRET: SECRET });
    const slow = fakeDeps();
    slow.chain.getBlockNumber = async () => {
      await new Promise((r) => setTimeout(r, 1500));
      return 100n;
    };
    sync.overrideSyncDeps(slow);
    const started = Date.now();
    const res = await route.GET(request('GET', { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(await db.syncRun.count({ where: { chainId: CHAIN } })).toBe(0); // not finished yet
    await settleBackground();
    // the run finished and was recorded (whether it was ok is the first test's business)
    expect(await db.syncRun.count({ where: { chainId: CHAIN } })).toBe(1);
  });

  it('an unknown trigger label is recorded as "cron" (it grants nothing), POST works like GET', async () => {
    const { route } = await load({ CRON_SECRET: SECRET });
    const res = await route.POST(
      request('POST', { authorization: `Bearer ${SECRET}`, 'x-sync-trigger': 'admin; drop table' }),
    );
    expect(res.status).toBe(200);
    await settleBackground();
    expect((await db.syncRun.findFirstOrThrow({ where: { chainId: CHAIN } })).trigger).toBe('cron');
  });

  it('two calls at once both get 200 and only one sync runs (the lease)', async () => {
    const { route, sync } = await load({ CRON_SECRET: SECRET });
    const slow = fakeDeps();
    slow.chain.getBlockNumber = async () => {
      await new Promise((r) => setTimeout(r, 1200));
      return 100n;
    };
    sync.overrideSyncDeps(slow);
    const auth = { authorization: `Bearer ${SECRET}` };
    const [a, b] = await Promise.all([
      route.GET(request('GET', auth)),
      route.GET(request('GET', auth)),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    await settleBackground();
    expect(await db.syncRun.count({ where: { chainId: CHAIN } })).toBe(1);
  });

  it('a failing chain read is recorded with a short error and no address, and the lock is released', async () => {
    const { route, sync } = await load({ CRON_SECRET: SECRET });
    const broken = fakeDeps();
    broken.chain.getBlockNumber = async () => {
      throw new Error('connect ECONNREFUSED https://rpc.example.test:8545 failed');
    };
    sync.overrideSyncDeps(broken);
    const res = await route.GET(request('GET', { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(200);
    await settleBackground();
    const run = await db.syncRun.findFirstOrThrow({ where: { chainId: CHAIN } });
    expect(run.ok).toBe(false);
    expect(String(run.error)).not.toMatch(/https?:/);
    const lock = await db.syncLock.findUniqueOrThrow({ where: { id: String(CHAIN) } });
    expect(lock.lockedUntil).toBeNull();
  });
});

describe('the production boot check', () => {
  const GOOD = {
    NODE_ENV: 'production',
    CHAIN_ID: '1990',
    NEXT_PUBLIC_CHAIN_ID: '1990',
    APP_URL: 'https://app.example.test',
    NEXT_PUBLIC_APP_URL: 'https://app.example.test',
    DATABASE_URL: 'postgresql://user:pw@db.prod.example.test/tidewire_prod',
    BETTER_AUTH_SECRET: 'Kq8vZ2mXr4TnB7yLc1WdPf6HsJ9aEu3G0oIiVx5N',
    DATA_ENCRYPTION_KEY: Buffer.from(
      Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256),
    ).toString('base64'),
    EMAIL_TRANSPORT: 'resend',
    RESEND_API_KEY: 'key',
    EMAIL_FROM: 'Tidewire <no-reply@app.example.test>',
    CRON_SECRET: SECRET,
  };

  async function boot(env: Record<string, string>) {
    vi.resetModules();
    for (const [k, v] of Object.entries({ ...BASE_ENV, ...env })) vi.stubEnv(k, v);
    const errors: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((m: unknown) => void errors.push(String(m)));
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`process.exit(${code})`);
    }) as never);
    const { assertWebEnvAtBoot } = await import('../instrumentation.node');
    let exited = false;
    try {
      assertWebEnvAtBoot();
    } catch (e) {
      exited = /process\.exit/.test((e as Error).message);
    }
    vi.restoreAllMocks();
    return { exited, output: errors.join('\n') };
  }

  it('starts with a complete production environment on chain 1990 (the recorded router and QUSDC)', async () => {
    expect(await boot(GOOD)).toEqual({ exited: false, output: '' });
  });

  it('refuses the local chain in production and names the variable, not a value', async () => {
    const r = await boot({ ...GOOD, CHAIN_ID: '31337', NEXT_PUBLIC_CHAIN_ID: '31337' });
    expect(r.exited).toBe(true);
    expect(r.output).toContain('CHAIN_ID');
    expect(r.output).not.toContain(GOOD.BETTER_AUTH_SECRET);
    expect(r.output).not.toContain(GOOD.DATABASE_URL);
  });

  it('refuses a localhost address, a missing CRON_SECRET and a placeholder secret', async () => {
    for (const [override, name] of [
      [
        { APP_URL: 'http://localhost:3000', NEXT_PUBLIC_APP_URL: 'http://localhost:3000' },
        'APP_URL',
      ],
      [{ CRON_SECRET: '' }, 'CRON_SECRET'],
      [{ BETTER_AUTH_SECRET: 'a'.repeat(40) }, 'BETTER_AUTH_SECRET'],
    ] as const) {
      const r = await boot({ ...GOOD, ...override });
      expect(r.exited, name).toBe(true);
      expect(r.output, name).toContain(name);
    }
  });

  it('development and tests are unaffected', async () => {
    expect(await boot({ NODE_ENV: 'development' })).toEqual({ exited: false, output: '' });
  });
});
