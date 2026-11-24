import { PrismaClient } from '@prisma/client';

/**
 * The RAW Prisma client: no tenant scoping. Allowed only in system code (the indexer, admin, seed, jobs)
 * and in tests. Application services use forOrg(orgId). ESLint restricts importing this entry point
 * from packages/core except under `system/` folders.
 */
export { PrismaClient } from '@prisma/client';

let shared: PrismaClient | undefined;

/** The process-wide client for DATABASE_URL (created lazily, so importing this file never connects). */
export function getPrisma(): PrismaClient {
  shared ??= new PrismaClient();
  return shared;
}

/** Appends pool settings that suit a hosted Neon database unless the URL already sets them. */
export function withPoolSettings(url: string, connectionLimit = 5): string {
  const u = new URL(url);
  if (!u.searchParams.has('connection_limit'))
    u.searchParams.set('connection_limit', String(connectionLimit));
  if (!u.searchParams.has('pool_timeout')) u.searchParams.set('pool_timeout', '30');
  return u.toString();
}

/** A client for an explicit URL (used by tests and scripts that must not rely on DATABASE_URL). */
export function createPrismaClient(url: string): PrismaClient {
  return new PrismaClient({ datasourceUrl: withPoolSettings(url) });
}
