import { handler } from '@/lib/api';
import { loadInvoiceView } from '@/lib/api/invoice-routes';
import { idParams } from '@/lib/api/params';

/** GET /api/v1/invoices/{id}: everything the drawer shows (lines, totals, timeline, payments). */
export const GET = handler({
  name: 'invoices.get',
  auth: 'org',
  permission: 'invoices:read',
  params: idParams,
  async run({ ctx, params, deps }) {
    return { body: await loadInvoiceView(ctx, deps, params.id) };
  },
});
