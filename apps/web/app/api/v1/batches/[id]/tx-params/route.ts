import { batchTxParams, getBatch } from '@tidewire/core';
import { handler, toBatchTxView } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/** GET /api/v1/batches/{id}/tx-params: the exact `batchPayout` call, rebuilt from the stored lines (a reload shows the same). */
export const GET = handler({
  name: 'batches.txParams',
  auth: 'org',
  permission: 'payouts:create',
  params: idParams,
  async run({ ctx, params, deps }) {
    const batch = await getBatch(ctx, params.id);
    return { body: toBatchTxView(batchTxParams(batch, batch.lines, await deps.payoutConfig())) };
  },
});
