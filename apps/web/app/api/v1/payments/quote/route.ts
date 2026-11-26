import { quotePayout, quotePayoutBody } from '@tidewire/core';
import { handler } from '@/lib/api';
import { formatAmount } from '@tidewire/core/money';

/**
 * POST /api/v1/payments/quote: what a payout would cost, before anything is created. The fee is the router's live
 * payout fee. (The network-fee estimate in dollars arrives with the QIE Oracle in M10 and is simply absent now.)
 */
export const POST = handler({
  name: 'payments.quote',
  auth: 'org',
  permission: 'payouts:create',
  body: quotePayoutBody,
  async run({ ctx, body, deps }) {
    const q = await quotePayout(ctx, body, await deps.payoutConfig());
    const money = (units: bigint) => ({ units: units.toString(), display: formatAmount(units) });
    return {
      body: {
        recipient: q.recipient,
        amount: money(q.amountUnits),
        fee: money(q.feeUnits),
        senderPays: money(q.senderPaysUnits),
        feeBps: q.feeBps,
      },
    };
  },
});
