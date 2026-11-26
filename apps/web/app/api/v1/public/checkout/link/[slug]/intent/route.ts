import { createIntent } from '@tidewire/core';
import { handler, toIntentView } from '@/lib/api';
import { limitIntents, slugParams } from '@/lib/api/public';

/**
 * POST /api/v1/public/checkout/link/{slug}/intent [I]: the payment for a payment link. A reusable link gets a fresh
 * intent for every payer (a transaction reference can be settled only once); an expired, disabled or paid link refuses.
 */
export const POST = handler({
  name: 'checkout.link.intent',
  auth: 'public',
  idempotent: true,
  params: slugParams,
  async run({ ctx, params, req, deps }) {
    await limitIntents(deps, req, `link:${params.slug}`);
    const intent = await createIntent(
      ctx,
      { kind: 'link', slug: params.slug },
      await deps.payoutConfig(),
    );
    return { status: 201, body: toIntentView(intent) };
  },
});
