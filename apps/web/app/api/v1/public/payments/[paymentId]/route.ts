import { getPublicPaymentStatus } from '@tidewire/core';
import { z } from 'zod';
import { handler, toPublicPaymentView } from '@/lib/api';
import { paymentIdParams } from '@/lib/api/public';

const refQuery = z.object({ ref: z.string().trim().min(1).max(80) });

/** Statuses where the answer can change by reading the chain: the payer has signed, or is about to. */
const AWAITING_CHAIN = new Set(['AWAITING_FUNDING', 'SETTLING']);

/**
 * GET /api/v1/public/payments/{paymentId}?ref=: status polling on the checkout (the ref is the bearer secret).
 *
 * Production has no always-on worker, so while a payment waits for the chain this poll also asks for a short sync
 * (a few seconds, at most one per ~3 s across ALL callers: the sync's lease enforces it, so strangers polling cannot
 * hammer the RPC or the database). The status itself is still only ever changed by the indexer applying router events,
 * never by this request or by anything the browser says (CLAUDE.md rule 4).
 */
export const GET = handler({
  name: 'public.payment',
  auth: 'public',
  rateLimit: { limit: 120, windowSeconds: 60 }, // the checkout polls every 3 s
  params: paymentIdParams,
  query: refQuery,
  async run({ params, query, deps }) {
    let status = await getPublicPaymentStatus(deps.db, params.paymentId, query.ref);
    if (AWAITING_CHAIN.has(status.status) && deps.syncForStatus) {
      // A failed sync must never fail the poll: the status below is whatever the database already says.
      await deps.syncForStatus().catch(() => undefined);
      status = await getPublicPaymentStatus(deps.db, params.paymentId, query.ref);
    }
    return { body: toPublicPaymentView(status) };
  },
});
