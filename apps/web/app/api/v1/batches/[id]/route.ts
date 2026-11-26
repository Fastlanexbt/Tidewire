import { getBatch } from '@tidewire/core';
import { handler, toBatchDetail } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/** GET /api/v1/batches/{id}: the batch with every line and its live status (the page polls this while it settles). */
export const GET = handler({
  name: 'batches.get',
  auth: 'org',
  permission: 'payments:read',
  params: idParams,
  async run({ ctx, params }) {
    return { body: toBatchDetail(await getBatch(ctx, params.id)) };
  },
});
