import { assertSafeTestDatabase, loadRootEnv } from '@tidewire/config';
import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from './system';

/**
 * A client for the TEST database only. It refuses (throws) when TEST_DATABASE_URL is missing, is the same
 * database as DATABASE_URL, or NODE_ENV=production. Integration tests must use this and never getPrisma().
 */
export function createTestDb(): PrismaClient {
  loadRootEnv();
  return createPrismaClient(assertSafeTestDatabase(process.env));
}

let counter = 0;

/** A unique, readable suffix so parallel test files never collide on slugs, emails or addresses. */
export function uid(prefix = 't'): string {
  counter += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${counter}-${rand}`;
}
