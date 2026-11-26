import type { DbClient } from '@tidewire/db';
import { forOrg } from '@tidewire/db';
import type { Ctx } from './context';

/**
 * A client restricted to one organization, for reads and single writes outside a transaction. Typed as
 * `DbClient` for the same reason as `orgTransaction`. Inside an existing transaction it returns that
 * transaction's client unchanged (the outer scope applies).
 */
export function orgClient(ctx: Pick<Ctx, 'db'>, organizationId: string): DbClient {
  if (!('$transaction' in ctx.db)) return ctx.db;
  return forOrg(ctx.db, organizationId) as unknown as DbClient;
}

/**
 * A transaction in which EVERY query is restricted to one organization (CLAUDE.md rule 8, SECURITY T7).
 *
 * `forOrg()` returns an extended client; Prisma applies its query extension inside an interactive transaction
 * opened on that client, so `tx.wallet.findMany()` sees only this organization's rows and `tx.wallet.create()`
 * stamps the organization. A test proves it (`tenant-tx.test.ts`). Models that are not tenant data (User,
 * Organization, Session) are refused inside it, so use a plain transaction for those.
 *
 * The cast is the one place the extended client's type is widened to `DbClient`: at runtime it has every
 * model and `$queryRaw`, so services written against `DbClient` (audit, ledger) work unchanged. Raw SQL is NOT
 * scoped (see forOrg), so only use it with ids the service already verified.
 *
 * If `ctx.db` is already a transaction (a service composed inside another), the outer transaction owns the
 * scope and `fn` runs on it directly.
 */
export async function orgTransaction<T>(
  ctx: Pick<Ctx, 'db'>,
  organizationId: string,
  fn: (tx: DbClient) => Promise<T>,
): Promise<T> {
  if (!('$transaction' in ctx.db)) return fn(ctx.db);
  return forOrg(ctx.db, organizationId).$transaction((tx) => fn(tx as unknown as DbClient), {
    maxWait: 10_000,
    timeout: 60_000,
  });
}
