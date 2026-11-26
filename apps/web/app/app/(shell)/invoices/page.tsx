import { invoiceSummary, listInvoices } from '@tidewire/core';
import type { Metadata } from 'next';
import { InvoicesView } from '@/components/invoices/invoices-view';
import { ErrorState } from '@/components/ui/empty-state';
import { toInvoiceListItem, toInvoiceSummary } from '@/lib/api';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Invoices' };
export const dynamic = 'force-dynamic';

export default async function InvoicesPage() {
  const { ctx } = await requireUser();
  if (!ctx)
    return <ErrorState title="No organization" description="Create an organization first." />;
  const [page, summary] = await Promise.all([
    listInvoices(ctx, { limit: 25 }),
    invoiceSummary(ctx),
  ]);
  const now = ctx.clock.now();
  return (
    <InvoicesView
      initial={{
        data: page.data.map((invoice) => toInvoiceListItem(invoice, now)),
        nextCursor: page.nextCursor,
        summary: toInvoiceSummary(summary),
      }}
    />
  );
}
