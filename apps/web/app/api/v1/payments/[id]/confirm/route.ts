import { getPayment } from '@tidewire/core';
import { handler, toPaymentDetailView } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/**
 * POST /api/v1/payments/{id}/confirm: "look at my transaction on the chain now" (the fast confirmation, CLAUDE.md rule 4).
 * The browser sends nothing: the server reads the payment's reported transaction itself, and once it is CONFIRMATIONS blocks
 * deep applies its router events through the indexer's own entry point (`applyBlockEvents`, the state machine, the ledger).
 * Before that it only says how far along it is ("1 of 3"). Applying twice, or alongside the indexer, changes nothing.
 */
export const POST = handler({
  name: 'payments.confirm',
  auth: 'org',
  rateLimit: { limit: 120, windowSeconds: 60, by: 'user' }, // the screen asks about every 2 s while it waits
  params: idParams,
  async run({ ctx, params, deps }) {
    await getPayment(ctx, params.id); // authorizes: payments:read, and the payment is this organization's
    const result = (await deps.confirmPayment?.(params.id)) ?? null;
    return {
      body: {
        progress: result?.progress ?? { state: 'pending' },
        payment: toPaymentDetailView(await getPayment(ctx, params.id)),
      },
    };
  },
});
