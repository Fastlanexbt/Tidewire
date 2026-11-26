import { cancelInvoice } from '@tidewire/core';
import { handler } from '@/lib/api';
import { loadInvoiceView } from '@/lib/api/invoice-routes';
import { idParams } from '@/lib/api/params';

/** POST /api/v1/invoices/{id}/cancel: not for a paid invoice; waiting payments are cancelled with it. */
export const POST = handler({
  name: 'invoices.cancel',
  auth: 'org',
  permission: 'invoices:manage',
  params: idParams,
  async run({ ctx, params, deps }) {
    await cancelInvoice(ctx, params.id);
    return { body: await loadInvoiceView(ctx, deps, params.id) };
  },
});
