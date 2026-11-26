import type { Customer, DbClient } from '@tidewire/db';
import { writeAudit } from '../audit';
import { assert, orgIdOf } from '../authz';
import type { Ctx } from '../context';
import { orgClient, orgTransaction } from '../tenant';
import type { CreateCustomerBody, ListCustomersQuery } from './schemas';

export async function listCustomers(ctx: Ctx, query: ListCustomersQuery): Promise<Customer[]> {
  assert(ctx, 'invoices:read');
  const search = query.q?.trim();
  return orgClient(ctx, orgIdOf(ctx)).customer.findMany({
    where: search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {},
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: query.limit,
  });
}

/** Creates a customer inside the caller's transaction (the invoice form creates one inline with the invoice). */
export async function createCustomerIn(
  tx: DbClient,
  ctx: Ctx,
  input: CreateCustomerBody,
): Promise<Customer> {
  const organizationId = orgIdOf(ctx);
  const customer = await tx.customer.create({
    data: {
      organizationId,
      type: input.type,
      name: input.name,
      email: input.email ?? null,
      country: input.country ?? null,
      addressLine: input.addressLine ?? null,
      taxId: input.taxId ?? null,
    },
  });
  await writeAudit(tx, {
    organizationId,
    actor: ctx.actor,
    action: 'customer.created',
    targetType: 'Customer',
    targetId: customer.id,
  });
  return customer;
}

export async function createCustomer(ctx: Ctx, input: CreateCustomerBody): Promise<Customer> {
  assert(ctx, 'invoices:manage');
  const organizationId = orgIdOf(ctx);
  return orgTransaction(ctx, organizationId, (tx) => createCustomerIn(tx, ctx, input));
}
