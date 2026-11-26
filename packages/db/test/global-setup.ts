import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { assertSafeTestDatabase, loadRootEnv } from '@tidewire/config';

const DB_PACKAGE_DIR = path.resolve(import.meta.dirname, '..');

/** A hosted Neon compute that auto-suspended refuses the first connection (Prisma P1001) while it wakes. */
const ATTEMPTS = 4;
const WAIT_MS = 4000;

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Vitest globalSetup for every project that talks to the database.
 *
 * 1. Refuses to run (throws) unless TEST_DATABASE_URL is set, is not the same database as DATABASE_URL,
 *    and NODE_ENV is not production.
 * 2. Applies the committed migrations to the TEST database only (`prisma migrate deploy`; concurrent
 *    runs are serialized by Prisma's advisory lock, and an up-to-date database is a no-op). If the
 *    database is asleep (P1001) it retries a few times: that is the only error it retries.
 */
export default function setup(): void {
  loadRootEnv();
  assertSafeTestDatabase(process.env);

  let last = { stdout: '', stderr: '' };
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const result = spawnSync(
      'node scripts/with-root-env.cjs --test-db pnpm exec prisma migrate deploy',
      {
        shell: true,
        cwd: DB_PACKAGE_DIR,
        encoding: 'utf8',
        env: process.env,
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    if (result.status === 0) return;
    last = { stdout: result.stdout, stderr: result.stderr };
    const asleep = /P1001|Can't reach database server/.test(`${result.stdout}${result.stderr}`);
    if (!asleep) break;
    if (attempt < ATTEMPTS) sleep(WAIT_MS);
  }
  // The wrapper already redacts connection strings from this output.
  throw new Error(`Could not migrate the test database:\n${last.stdout}\n${last.stderr}`);
}
