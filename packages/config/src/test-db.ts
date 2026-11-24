import { dbIdentity } from './env';
import type { RawEnv } from './env';

/**
 * Guard for every database test setup (used from M2). Tests migrate and truncate the test
 * database, so they refuse to run unless it is clearly separate from dev and production.
 * Returns the test database URL when it is safe to use.
 */
export function assertSafeTestDatabase(raw: RawEnv = process.env): string {
  if (raw.NODE_ENV === 'production') {
    throw new Error('Refusing to run database tests with NODE_ENV=production.');
  }
  const testUrl = raw.TEST_DATABASE_URL;
  if (!testUrl) {
    throw new Error('Refusing to run database tests: TEST_DATABASE_URL is not set.');
  }
  const devUrl = raw.DATABASE_URL;
  if (devUrl && dbIdentity(devUrl) === dbIdentity(testUrl)) {
    throw new Error(
      'Refusing to run database tests: TEST_DATABASE_URL points at the same database as DATABASE_URL.',
    );
  }
  return testUrl;
}
