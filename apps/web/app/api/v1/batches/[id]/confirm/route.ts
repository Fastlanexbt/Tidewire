import { getBatch } from '@tidewire/core';
import { handler, toBatchDetail } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/**
 * POST /api/v1/batches/{id}/confirm: the fast confirmation for a batch's one transaction (see payments/{id}/confirm). Every
 * line and the batch itself are settled by the chain's own events, applied by the server once the transaction is
 * CONFIRMATIONS blocks deep; nothing the browser says is trusted.
 */
export const POST = handler({
  name: 'batches.confirm',
  auth: 'org',
  rateLimit: { limit: 120, windowSeconds: 60, by: 'user' },
  params: idParams,
  async run({ ctx, params, deps }) {
    await getBatch(ctx, params.id); // authorizes: payments:read, and the batch is this organization's
    const result = (await deps.confirmBatch?.(params.id)) ?? null;
    return {
      body: {
        progress: result?.progress ?? { state: 'pending' },
        batch: toBatchDetail(await getBatch(ctx, params.id)),
      },
    };
  },
});
