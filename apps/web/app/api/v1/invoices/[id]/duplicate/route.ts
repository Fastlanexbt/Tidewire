import { duplicateInvoice } from '@tidewire/core';
import { handler } from '@/lib/api';
import { loadInvoiceView } from '@/lib/api/invoice-routes';
import { idParams } from '@/lib/api/params';

/** POST /api/v1/invoices/{id}/duplicate [I]: a new DRAFT with the same customer and lines (new number, today's dates). */
export const POST = handler({
  name: 'invoices.duplicate',
  auth: 'org',
  permission: 'invoices:manage',
  idempotent: true,
  params: idParams,
  async run({ ctx, params, deps }) {
    const copy = await duplicateInvoice(ctx, params.id);
    return { status: 201, body: await loadInvoiceView(ctx, deps, copy.id) };
  },
});
