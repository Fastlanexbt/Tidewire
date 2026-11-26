import { cancelBatch, getBatch } from '@tidewire/core';
import { handler, toBatchDetail } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/** POST /api/v1/batches/{id}/cancel: only before anything was signed. The lines are cancelled with it. */
export const POST = handler({
  name: 'batches.cancel',
  auth: 'org',
  permission: 'payouts:create',
  params: idParams,
  async run({ ctx, params }) {
    await cancelBatch(ctx, params.id);
    return { body: toBatchDetail(await getBatch(ctx, params.id)) };
  },
});
