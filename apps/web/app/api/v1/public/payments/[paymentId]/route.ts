import { getPublicPaymentStatus } from '@tidewire/core';
import { z } from 'zod';
import { handler, toPublicPaymentView } from '@/lib/api';
import { paymentIdParams } from '@/lib/api/public';

const refQuery = z.object({ ref: z.string().trim().min(1).max(80) });

/** GET /api/v1/public/payments/{paymentId}?ref=: status polling on the checkout (the ref is the bearer secret). */
export const GET = handler({
  name: 'public.payment',
  auth: 'public',
  rateLimit: { limit: 120, windowSeconds: 60 }, // the checkout polls every 3 s
  params: paymentIdParams,
  query: refQuery,
  async run({ params, query, deps }) {
    return {
      body: toPublicPaymentView(await getPublicPaymentStatus(deps.db, params.paymentId, query.ref)),
    };
  },
});
