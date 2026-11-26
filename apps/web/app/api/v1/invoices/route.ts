import {
  createInvoice,
  createInvoiceBody,
  invoiceSummary,
  listInvoices,
  listInvoicesQuery,
} from '@tidewire/core';
import { handler, toInvoiceListItem, toInvoiceSummary } from '@/lib/api';
import { loadInvoiceView } from '@/lib/api/invoice-routes';

/** GET /api/v1/invoices?status=SENT,VIEWED&q=&cursor=: the list, plus the summary strip (outstanding, overdue, paid). */
export const GET = handler({
  name: 'invoices.list',
  auth: 'org',
  permission: 'invoices:read',
  query: listInvoicesQuery,
  async run({ ctx, query, deps }) {
    const [page, summary] = await Promise.all([listInvoices(ctx, query), invoiceSummary(ctx)]);
    const now = deps.clock.now();
    return {
      body: {
        data: page.data.map((invoice) => toInvoiceListItem(invoice, now)),
        nextCursor: page.nextCursor,
        summary: toInvoiceSummary(summary),
      },
    };
  },
});

/** POST /api/v1/invoices [I]: create a DRAFT. Totals are computed here, never taken from the browser. */
export const POST = handler({
  name: 'invoices.create',
  auth: 'org',
  permission: 'invoices:manage',
  idempotent: true,
  body: createInvoiceBody,
  async run({ ctx, body, deps }) {
    const created = await createInvoice(ctx, body);
    return { status: 201, body: await loadInvoiceView(ctx, deps, created.id) };
  },
});
