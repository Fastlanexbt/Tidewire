import { getPublicPaymentStatus } from '@tidewire/core';
import { z } from 'zod';
import { handler, toPublicPaymentView } from '@/lib/api';
import { paymentIdParams } from '@/lib/api/public';

const confirmBody = z.object({ ref: z.string().trim().min(1).max(80) });

/**
 * POST /api/v1/public/payments/{paymentId}/confirm { ref }: the payer's checkout asks the server to look at the payment's
 * transaction on the chain now (the fast confirmation, CLAUDE.md rule 4). The reference is the bearer secret, as for the
 * status poll. The server reads the chain itself; nothing the browser sends can complete a payment.
 */
export const POST = handler({
  name: 'public.payment.confirm',
  auth: 'public',
  rateLimit: { limit: 120, windowSeconds: 60 }, // the checkout asks about every 2 s while it waits
  params: paymentIdParams,
  body: confirmBody,
  async run({ params, body, deps }) {
    await getPublicPaymentStatus(deps.db, params.paymentId, body.ref); // 404 unless the id and the reference match
    const result = (await deps.confirmPayment?.(params.paymentId)) ?? null;
    // No transaction was reported (the browser sent it but could not tell us): the status poll's own short sync still finds it.
    if (!result || result.progress.state === 'not_sent') {
      await deps.syncForStatus?.().catch(() => undefined);
    }
    return {
      body: {
        progress: result?.progress ?? { state: 'pending' },
        payment: toPublicPaymentView(
          await getPublicPaymentStatus(deps.db, params.paymentId, body.ref),
        ),
      },
    };
  },
});
