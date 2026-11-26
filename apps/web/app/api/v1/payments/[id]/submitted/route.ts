import { getPayment, reportPayoutTx, reportTxBody } from '@tidewire/core';
import { handler, toPaymentDetailView } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/**
 * POST /api/v1/payments/{id}/submitted { txHash }: the wallet sent the transaction. Moves the payment to SETTLING
 * ("Confirming on QIE") and nothing further: only the indexer can ever complete it.
 */
export const POST = handler({
  name: 'payments.submitted',
  auth: 'org',
  permission: 'payouts:create',
  params: idParams,
  body: reportTxBody,
  async run({ ctx, params, body }) {
    await reportPayoutTx(ctx, params.id, body.txHash);
    return { body: toPaymentDetailView(await getPayment(ctx, params.id)) };
  },
});
