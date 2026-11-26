import { getInvoice } from '@tidewire/core';
import { handler } from '@/lib/api';
import { toPaper } from '@/lib/api/commerce-views';
import { idParams } from '@/lib/api/params';
import { pdfResponse, renderInvoicePdf } from '@/lib/pdf/documents';

/** GET /api/v1/invoices/{id}/pdf: the invoice as a PDF download (members only; the customer has /api/v1/public/invoices/{publicId}/pdf). */
export const GET = handler({
  name: 'invoices.pdf',
  auth: 'org',
  permission: 'invoices:read',
  params: idParams,
  async run({ ctx, params, deps }) {
    const invoice = await getInvoice(ctx, params.id);
    const org = await deps.db.organization.findUniqueOrThrow({
      where: { id: invoice.organizationId },
      select: { name: true },
    });
    const bytes = await renderInvoicePdf(toPaper(invoice, org.name, deps.clock.now()));
    return pdfResponse(bytes, `${invoice.number}.pdf`);
  },
});
