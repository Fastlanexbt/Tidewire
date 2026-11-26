import { getPublicPaymentStatus, reportPublicTx, reportTxBody } from '@tidewire/core';
import { z } from 'zod';
import { handler, toPublicPaymentView } from '@/lib/api';
import { paymentIdParams } from '@/lib/api/public';

const submittedBody = reportTxBody.extend({ ref: z.string().trim().min(1).max(80) });

/**
 * POST /api/v1/public/payments/{paymentId}/submitted { ref, txHash }: the payer's wallet sent the transaction. Moves the
 * payment to SETTLING ("Confirming on QIE") and nothing further: only the indexer can complete it.
 */
export const POST = handler({
  name: 'public.payment.submitted',
  auth: 'public',
  params: paymentIdParams,
  body: submittedBody,
  async run({ ctx, params, body, deps }) {
    await reportPublicTx(ctx, params.paymentId, { ref: body.ref, txHash: body.txHash });
    return {
      body: toPublicPaymentView(await getPublicPaymentStatus(deps.db, params.paymentId, body.ref)),
    };
  },
});
