import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { assertSafeTestDatabase, loadRootEnv } from '@tidewire/config';

const DB_PACKAGE_DIR = path.resolve(import.meta.dirname, '..');

/**
 * Vitest globalSetup for every project that talks to the database.
 *
 * 1. Refuses to run (throws) unless TEST_DATABASE_URL is set, is not the same database as DATABASE_URL,
 *    and NODE_ENV is not production.
 * 2. Applies the committed migrations to the TEST database only (`prisma migrate deploy`; concurrent
 *    runs are serialized by Prisma's advisory lock, and an up-to-date database is a no-op).
 */
export default function setup(): void {
  loadRootEnv();
  assertSafeTestDatabase(process.env);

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
  if (result.status !== 0) {
    // The wrapper already redacts connection strings from this output.
    throw new Error(`Could not migrate the test database:\n${result.stdout}\n${result.stderr}`);
  }
}
