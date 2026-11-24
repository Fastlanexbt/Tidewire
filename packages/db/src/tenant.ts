import type { PrismaClient } from '@prisma/client';

/**
 * Tenant isolation (DATABASE_SCHEMA.md §4). `forOrg(orgId)` returns a Prisma client that can only see and
 * write one organization's rows:
 *
 *  - models with an `organizationId` column get `organizationId = orgId` injected into every read,
 *    update and delete, and set on create (a create naming another org throws);
 *  - child models without that column (InvoiceLineItem, PaymentEvent, LedgerEntry) are scoped through
 *    their parent relation, and cannot be created through this client;
 *  - every other model (User, Session, ChainEvent, ...) is refused: use the system client for those.
 *
 * Raw queries ($queryRaw, $executeRaw) are NOT scoped. Do not use them with this client.
 */

/** Models with a direct `organizationId` column (optional on Notification, AuditLog, LedgerAccount). */
export const ORG_SCOPED_MODELS: ReadonlySet<string> = new Set([
  'Membership',
  'Invitation',
  'Wallet',
  'Recipient',
  'Customer',
  'Invoice',
  'PaymentLink',
  'Payment',
  'Batch',
  'Approval',
  'LedgerAccount',
  'Notification',
  'AuditLog',
  'UnmatchedIncoming',
]);

/** Child models scoped through the relation named here. */
export const ORG_VIA_RELATION: Readonly<Record<string, string>> = {
  InvoiceLineItem: 'invoice',
  PaymentEvent: 'payment',
  LedgerEntry: 'account',
};

export class TenantScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantScopeError';
  }
}

type Args = Record<string, unknown>;

const WHERE_OPERATIONS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findUnique',
  'findUniqueOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
]);

const asArray = (v: unknown): unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** Adds a condition to `where` with AND, so it cannot be widened by the caller's own filter. */
function scopeWhere(where: unknown, condition: Args): Args {
  const base = (where ?? {}) as Args;
  return { ...base, AND: [...asArray(base.AND), condition] };
}

function withOrg(data: unknown, orgId: string, model: string): unknown {
  const row = (data ?? {}) as Args;
  if (row.organizationId !== undefined && row.organizationId !== orgId) {
    throw new TenantScopeError(`${model}: refusing to write a row for another organization`);
  }
  return { ...row, organizationId: orgId };
}

function scopeArgs(model: string, operation: string, args: Args, orgId: string): Args {
  const via = ORG_VIA_RELATION[model];
  const direct = ORG_SCOPED_MODELS.has(model);
  if (!direct && !via) {
    throw new TenantScopeError(
      `${model} is not tenant-scoped; forOrg() refuses it. Use the system client for this model.`,
    );
  }
  const condition: Args = direct
    ? { organizationId: orgId }
    : { [via as string]: { organizationId: orgId } };

  if (WHERE_OPERATIONS.has(operation)) {
    return { ...args, where: scopeWhere(args.where, condition) };
  }
  if (operation === 'upsert') {
    if (!direct)
      throw new TenantScopeError(
        `${model} cannot be written through forOrg(); write it via its parent.`,
      );
    return {
      ...args,
      where: scopeWhere(args.where, condition),
      create: withOrg(args.create, orgId, model),
      update: withOrg(args.update, orgId, model),
    };
  }
  if (operation === 'create') {
    if (!direct)
      throw new TenantScopeError(
        `${model} cannot be created through forOrg(); create it via its parent.`,
      );
    return { ...args, data: withOrg(args.data, orgId, model) };
  }
  if (operation === 'createMany' || operation === 'createManyAndReturn') {
    if (!direct)
      throw new TenantScopeError(
        `${model} cannot be created through forOrg(); create it via its parent.`,
      );
    const rows = asArray(args.data).map((r) => withOrg(r, orgId, model));
    return { ...args, data: rows };
  }
  throw new TenantScopeError(`${model}.${operation} is not supported through forOrg()`);
}

/** A client restricted to one organization. */
export function forOrg(client: PrismaClient, orgId: string) {
  if (!orgId) throw new TenantScopeError('forOrg() requires an organization id');
  return client.$extends({
    name: 'tidewire-tenant',
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          return query(scopeArgs(model, operation, args as Args, orgId) as typeof args);
        },
      },
    },
  });
}

export type TenantClient = ReturnType<typeof forOrg>;
