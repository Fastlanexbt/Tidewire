import { createIntent } from '@tidewire/core';
import { handler, toIntentView } from '@/lib/api';
import { limitIntents, publicIdParams } from '@/lib/api/public';

/**
 * POST /api/v1/public/checkout/invoice/{publicId}/intent [I]: the payment the customer will sign for, always the full
 * outstanding amount (there is no amount parameter). An unused intent made in the last 30 minutes is returned again.
 */
export const POST = handler({
  name: 'checkout.invoice.intent',
  auth: 'public',
  idempotent: true,
  params: publicIdParams,
  async run({ ctx, params, req, deps }) {
    await limitIntents(deps, req, `invoice:${params.publicId}`);
    const intent = await createIntent(
      ctx,
      { kind: 'invoice', publicId: params.publicId },
      await deps.payoutConfig(),
    );
    return { status: 201, body: toIntentView(intent) };
  },
});
