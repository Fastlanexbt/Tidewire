import { createBatch, createBatchBody, listBatches, listBatchesQuery } from '@tidewire/core';
import { handler, toBatchTxView, toBatchView } from '@/lib/api';

/** GET /api/v1/batches: the organization's recent batches, newest first. */
export const GET = handler({
  name: 'batches.list',
  auth: 'org',
  permission: 'payments:read',
  query: listBatchesQuery,
  async run({ ctx, query }) {
    const page = await listBatches(ctx, query);
    return { body: { data: page.data.map(toBatchView), nextCursor: page.nextCursor } };
  },
});

/**
 * POST /api/v1/batches [I]: the validated rows → a Batch with one payment per line, AWAITING_FUNDING. Every row is
 * checked again on the server; unknown wallets become recipients. Returns the exact values of the one transaction.
 */
export const POST = handler({
  name: 'batches.create',
  auth: 'org',
  permission: 'payouts:create',
  idempotent: true,
  body: createBatchBody,
  async run({ ctx, body, deps }) {
    const created = await createBatch(ctx, body, await deps.payoutConfig());
    return {
      status: 201,
      body: { batch: toBatchView(created.batch), tx: toBatchTxView(created.tx) },
    };
  },
});
