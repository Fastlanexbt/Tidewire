import { z } from 'zod';
import { handler } from '@/lib/api';

const query = z.object({
  action: z.enum(['payout', 'pay', 'batch']),
  lines: z.coerce.number().int().min(1).max(200).default(1),
});

/**
 * GET /api/v1/network-fee?action=payout|batch&lines=: the network fee in US dollars, as an ESTIMATE for review screens.
 * `{ available: true, usd, source: 'oracle' | 'qiedex', ageSeconds }` (the QIE Oracle when fresh, otherwise QIEDEX), or
 * `{ available: false, reason }` when neither can be read, or the oracle (fresh) disagrees with QIEDEX by more
 * than 5%: the screen then shows no estimate at all. It is display only and never used for a payment amount.
 */
export const GET = handler({
  name: 'networkFee.estimate',
  auth: 'org',
  permission: 'payments:read',
  query,
  async run({ query: q, deps }) {
    return { body: await deps.networkFee({ action: q.action, lines: q.lines }) };
  },
});
