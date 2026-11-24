import type { RawEnv } from './env';

/**
 * A complete, valid DEV environment made of obviously fake values, for unit tests only.
 * (Fake secrets: never use these anywhere real.)
 */
export function fakeDevEnv(overrides: RawEnv = {}): RawEnv {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@dev-db.example.test/tidewire_dev',
    TEST_DATABASE_URL: 'postgresql://user:pass@dev-db.example.test/tidewire_test',
    BETTER_AUTH_SECRET: 'test-only-better-auth-secret-0123456789abcdef',
    // 32 bytes of 0x01, base64
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    ...overrides,
  };
}
