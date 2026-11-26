import { PrismaClient } from '@prisma/client';

/**
 * The RAW Prisma client: no tenant scoping. Allowed only in system code (the indexer, admin, seed, jobs)
 * and in tests. Application services use forOrg(orgId). ESLint restricts importing this entry point
 * from packages/core except under `system/` folders.
 */
export { PrismaClient } from '@prisma/client';

let shared: PrismaClient | undefined;

/**
 * The process-wide client for DATABASE_URL (created lazily, so importing this file never connects). It goes
 * through `createPrismaClient`, so it gets the same pool and connect-timeout settings as every other client.
 */
export function getPrisma(): PrismaClient {
  if (!shared) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    shared = createPrismaClient(url);
  }
  return shared;
}

/**
 * Appends connection settings that suit a hosted Neon database, unless the URL already sets them:
 *  - `connection_limit` / `pool_timeout`: a small pool, and a long wait for a free connection;
 *  - `connect_timeout=30` (seconds): a Neon compute that auto-suspended needs a moment to wake, and Prisma's
 *    default is 5 s, so the first request after idle failed with P1001 "Can't reach database server". This is
 *    Neon's recommended remedy; a request now waits for the wake-up instead of returning a 500.
 */
export function withPoolSettings(url: string, connectionLimit = 5): string {
  const u = new URL(url);
  if (!u.searchParams.has('connection_limit'))
    u.searchParams.set('connection_limit', String(connectionLimit));
  if (!u.searchParams.has('pool_timeout')) u.searchParams.set('pool_timeout', '30');
  if (!u.searchParams.has('connect_timeout')) u.searchParams.set('connect_timeout', '30');
  return u.toString();
}

/** A client for an explicit URL (used by tests and scripts that must not rely on DATABASE_URL). */
export function createPrismaClient(url: string): PrismaClient {
  return new PrismaClient({ datasourceUrl: withPoolSettings(url) });
}
