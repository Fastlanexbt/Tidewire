import { getBatch, reportBatchTx, submitBatchBody } from '@tidewire/core';
import { handler, toBatchDetail } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/**
 * POST /api/v1/batches/{id}/submitted { txHash }: the wallet sent the one transaction. Every line goes to SETTLING
 * ("Confirming on QIE") and nothing further: only the indexer can complete a line or the batch.
 */
export const POST = handler({
  name: 'batches.submitted',
  auth: 'org',
  permission: 'payouts:create',
  params: idParams,
  body: submitBatchBody,
  async run({ ctx, params, body }) {
    await reportBatchTx(ctx, params.id, body.txHash);
    return { body: toBatchDetail(await getBatch(ctx, params.id)) };
  },
});
