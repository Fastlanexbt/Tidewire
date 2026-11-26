import {
  createCustomer,
  createCustomerBody,
  listCustomers,
  listCustomersQuery,
} from '@tidewire/core';
import { handler, toCustomerView } from '@/lib/api';

/** GET /api/v1/customers?q=: the organization's customers (for the invoice editor's picker). */
export const GET = handler({
  name: 'customers.list',
  auth: 'org',
  permission: 'invoices:read',
  query: listCustomersQuery,
  async run({ ctx, query }) {
    const customers = await listCustomers(ctx, query);
    return { body: { data: customers.map(toCustomerView) } };
  },
});

/** POST /api/v1/customers [I]: add a customer (the editor also creates one inline with the invoice). */
export const POST = handler({
  name: 'customers.create',
  auth: 'org',
  permission: 'invoices:manage',
  idempotent: true,
  body: createCustomerBody,
  async run({ ctx, body }) {
    return { status: 201, body: toCustomerView(await createCustomer(ctx, body)) };
  },
});
