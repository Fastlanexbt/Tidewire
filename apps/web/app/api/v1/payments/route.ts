import { createPayout, createPayoutBody, listPayments, listPaymentsQuery } from '@tidewire/core';
import { handler, toPaymentView, toTxParamsView } from '@/lib/api';

/** GET /api/v1/payments?direction=&kind=&status=&from=&to=&q=&limit=&cursor=: the organization's payments, newest first. */
export const GET = handler({
  name: 'payments.list',
  auth: 'org',
  permission: 'payments:read',
  query: listPaymentsQuery,
  async run({ ctx, query }) {
    const page = await listPayments(ctx, query);
    return { body: { data: page.data.map(toPaymentView), nextCursor: page.nextCursor } };
  },
});

/**
 * POST /api/v1/payments [I]: create a payout to a recipient. It is AWAITING_FUNDING (the sender's wallet has not
 * signed yet); the response carries the exact values the wallet call is built from.
 */
export const POST = handler({
  name: 'payments.create',
  auth: 'org',
  permission: 'payouts:create',
  idempotent: true,
  body: createPayoutBody,
  async run({ ctx, body, deps }) {
    const { payment, tx } = await createPayout(ctx, body, await deps.payoutConfig());
    return { status: 201, body: { payment: toPaymentView(payment), tx: toTxParamsView(tx) } };
  },
});
