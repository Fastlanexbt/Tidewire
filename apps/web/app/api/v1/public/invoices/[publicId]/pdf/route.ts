import { findPublicInvoice } from '@tidewire/core';
import { handler } from '@/lib/api';
import { toPaper } from '@/lib/api/commerce-views';
import { publicIdParams } from '@/lib/api/public';
import { pdfResponse, renderInvoicePdf } from '@/lib/pdf/documents';

/** GET /api/v1/public/invoices/{publicId}/pdf: the customer's copy. */
export const GET = handler({
  name: 'public.invoice.pdf',
  auth: 'public',
  rateLimit: { limit: 20, windowSeconds: 60 }, // rendering a PDF is the expensive public read
  params: publicIdParams,
  async run({ params, deps }) {
    const { invoice, org } = await findPublicInvoice(deps.db, params.publicId);
    const bytes = await renderInvoicePdf(toPaper(invoice, org.name, deps.clock.now()));
    return pdfResponse(bytes, `${invoice.number}.pdf`);
  },
});
