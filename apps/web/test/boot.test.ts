import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * ACCOUNT_TYPES.md §4.1 / SECURITY T16: the dev-only test wallet can NEVER run in production. The boot check
 * (instrumentation) must refuse to start when DEV_TEST_WALLET_ENABLED=true with NODE_ENV=production or on
 * chain 1990, and no test-wallet code may exist in the app source (the built bundle is scanned by
 * `pnpm check:bundle`).
 */

const VALID = {
  DATABASE_URL: 'postgresql://user:pw@db.example.test/tidewire_dev',
  BETTER_AUTH_SECRET: 'b'.repeat(40),
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  EMAIL_TRANSPORT: 'console',
  APP_URL: 'http://localhost:3000',
  CHAIN_ID: '31337',
  NEXT_PUBLIC_CHAIN_ID: '31337',
  NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
  NODE_ENV: 'development',
  DEV_TEST_WALLET_ENABLED: 'false',
} as const;

/** Runs the real boot check against `env`; returns what it printed and whether it tried to exit. */
async function boot(env: Record<string, string>) {
  vi.resetModules(); // webEnv() caches its first parse
  for (const [k, v] of Object.entries({ ...VALID, ...env })) vi.stubEnv(k, v);
  const errors: string[] = [];
  vi.spyOn(console, 'error').mockImplementation((m: unknown) => void errors.push(String(m)));
  const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`process.exit(${code})`);
  }) as never);
  const { assertWebEnvAtBoot } = await import('../instrumentation.node');
  let exited: string | null = null;
  try {
    assertWebEnvAtBoot();
  } catch (e) {
    exited = (e as Error).message;
  }
  return { exited, output: errors.join('\n'), exit };
}

beforeEach(() => {
  vi.unstubAllEnvs();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('boot refuses the dev test wallet in production', () => {
  it('starts normally with the flag off', async () => {
    const r = await boot({});
    expect(r.exited).toBeNull();
  });

  it('starts locally with the flag on (development, chain 31337)', async () => {
    expect((await boot({ DEV_TEST_WALLET_ENABLED: 'true' })).exited).toBeNull();
  });

  it('FAILS when the flag is true and NODE_ENV=production', async () => {
    const r = await boot({ DEV_TEST_WALLET_ENABLED: 'true', NODE_ENV: 'production' });
    expect(r.exited).toBe('process.exit(1)');
    expect(r.output).toContain('DEV_TEST_WALLET_ENABLED');
    expect(r.output).toMatch(/must be false when NODE_ENV=production or CHAIN_ID=1990/);
  });

  it('FAILS when the flag is true and the chain is 1990 (QIE Mainnet), even outside production', async () => {
    const r = await boot({
      DEV_TEST_WALLET_ENABLED: 'true',
      CHAIN_ID: '1990',
      NEXT_PUBLIC_CHAIN_ID: '1990',
    });
    expect(r.exited).toBe('process.exit(1)');
    expect(r.output).toContain('DEV_TEST_WALLET_ENABLED');
  });

  it('prints variable NAMES only, never a value', async () => {
    const r = await boot({ DEV_TEST_WALLET_ENABLED: 'true', NODE_ENV: 'production' });
    for (const secret of [
      VALID.BETTER_AUTH_SECRET,
      VALID.DATA_ENCRYPTION_KEY,
      'pw@db.example.test',
    ]) {
      expect(r.output).not.toContain(secret);
    }
  });

  it('also fails on a missing secret, naming it', async () => {
    const r = await boot({ BETTER_AUTH_SECRET: '' });
    expect(r.exited).toBe('process.exit(1)');
    expect(r.output).toContain('BETTER_AUTH_SECRET');
  });
});

describe('no test-wallet code in the app source', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (name === 'node_modules' || name === '.next' || name === 'test') return [];
      return statSync(full).isDirectory()
        ? walk(full)
        : /\.(ts|tsx|mjs|css)$/.test(name) && !/\.test\./.test(name)
          ? [full]
          : [];
    });

  it('scans a real number of files, and finds no flag reference and no Hardhat test key', () => {
    const files = ['app', 'components', 'lib'].flatMap((d) => walk(path.join(root, d)));
    expect(files.length).toBeGreaterThan(30);
    const offenders = files.filter((f) =>
      /DEV_TEST_WALLET|0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80/i.test(
        readFileSync(f, 'utf8'),
      ),
    );
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });
});
