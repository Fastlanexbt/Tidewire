import { cancelPayout, getPayment } from '@tidewire/core';
import { handler, toPaymentDetailView } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/** POST /api/v1/payments/{id}/cancel: stop a payout that has not been signed yet. */
export const POST = handler({
  name: 'payments.cancel',
  auth: 'org',
  permission: 'payouts:create',
  params: idParams,
  async run({ ctx, params }) {
    await cancelPayout(ctx, params.id);
    return { body: toPaymentDetailView(await getPayment(ctx, params.id)) };
  },
});
