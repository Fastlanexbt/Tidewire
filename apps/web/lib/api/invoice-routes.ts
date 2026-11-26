import { getInvoice } from '@tidewire/core';
import type { Ctx } from '@tidewire/core';
import type { ApiDeps } from './deps';
import { toInvoiceDetail } from './commerce-views';
import type { InvoiceDetailView } from './commerce-views';

/** Loads an invoice with its organization's name and shapes it for the API (shared by the invoice routes). */
export async function loadInvoiceView(
  ctx: Ctx,
  deps: Pick<ApiDeps, 'appUrl' | 'clock' | 'db'>,
  id: string,
): Promise<InvoiceDetailView> {
  const invoice = await getInvoice(ctx, id);
  const org = await deps.db.organization.findUniqueOrThrow({
    where: { id: invoice.organizationId },
    select: { name: true },
  });
  return toInvoiceDetail(invoice, org.name, deps.appUrl, deps.clock.now());
}
