import { getReceipt } from '@tidewire/core';
import { handler, toReceiptView } from '@/lib/api';
import { paymentIdParams } from '@/lib/api/public';

/** GET /api/v1/public/receipts/{paymentId}: only COMPLETED payments have a receipt; anything else is "not found". */
export const GET = handler({
  name: 'public.receipt',
  auth: 'public',
  params: paymentIdParams,
  async run({ params, deps }) {
    return { body: toReceiptView(await getReceipt(deps.db, params.paymentId)) };
  },
});
