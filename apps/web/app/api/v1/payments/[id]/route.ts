import { getPayment } from '@tidewire/core';
import { handler, toPaymentDetailView } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/** GET /api/v1/payments/{id}: one payment with its events (the timeline). Another organization's id is 404. */
export const GET = handler({
  name: 'payments.get',
  auth: 'org',
  permission: 'payments:read',
  params: idParams,
  async run({ ctx, params }) {
    return { body: toPaymentDetailView(await getPayment(ctx, params.id)) };
  },
});
