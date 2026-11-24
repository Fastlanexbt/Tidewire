import { describe, expect, it } from 'vitest';
import { assertSafeTestDatabase } from './index';

const dev = 'postgresql://user:pass@db.example.test/tidewire_dev';
const test = 'postgresql://user:pass@db.example.test/tidewire_test';

describe('assertSafeTestDatabase', () => {
  it('returns the test URL when it is separate from the dev database', () => {
    expect(assertSafeTestDatabase({ DATABASE_URL: dev, TEST_DATABASE_URL: test })).toBe(test);
  });

  it('refuses when TEST_DATABASE_URL is missing', () => {
    expect(() => assertSafeTestDatabase({ DATABASE_URL: dev })).toThrow(
      /TEST_DATABASE_URL is not set/,
    );
  });

  it('refuses when the two URLs are the same database (even with different options)', () => {
    expect(() => assertSafeTestDatabase({ DATABASE_URL: dev, TEST_DATABASE_URL: dev })).toThrow(
      /same database/,
    );
    expect(() =>
      assertSafeTestDatabase({ DATABASE_URL: dev, TEST_DATABASE_URL: `${dev}?sslmode=require` }),
    ).toThrow(/same database/);
  });

  it('refuses with NODE_ENV=production', () => {
    expect(() =>
      assertSafeTestDatabase({
        NODE_ENV: 'production',
        DATABASE_URL: dev,
        TEST_DATABASE_URL: test,
      }),
    ).toThrow(/NODE_ENV=production/);
  });
});
