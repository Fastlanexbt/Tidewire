import { listCustomers } from '@tidewire/core';
import type { Metadata } from 'next';
import { InvoiceEditor } from '@/components/invoices/invoice-editor';
import { ErrorState } from '@/components/ui/empty-state';
import { toCustomerView } from '@/lib/api';
import { isoDate } from '@/lib/format';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'New invoice' };
export const dynamic = 'force-dynamic';

const DAY_MS = 86_400_000;

export default async function NewInvoicePage() {
  const { ctx, active } = await requireUser();
  if (!ctx || !active)
    return <ErrorState title="No organization" description="Create an organization first." />;
  const customers = await listCustomers(ctx, { limit: 100 });
  const now = ctx.clock.now();
  return (
    <InvoiceEditor
      organizationName={active.org.name}
      customers={customers.map(toCustomerView)}
      today={isoDate(now)}
      defaultDue={isoDate(new Date(now.getTime() + 14 * DAY_MS))}
    />
  );
}
