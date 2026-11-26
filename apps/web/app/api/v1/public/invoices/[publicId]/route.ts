import { handler } from '@/lib/api';
import { loadPublicInvoice, publicIdParams } from '@/lib/api/public';

/**
 * GET /api/v1/public/invoices/{publicId}: the invoice as its customer sees it. A draft is "not found".
 * Marking it VIEWED is done by the page (it can tell a visitor from a signed-in member); this read never changes anything.
 */
export const GET = handler({
  name: 'public.invoice',
  auth: 'public',
  params: publicIdParams,
  async run({ params, deps }) {
    return { body: await loadPublicInvoice(deps, params.publicId) };
  },
});
