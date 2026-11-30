import { handler } from '@/lib/api';

/**
 * GET /api/v1/price/qie: the price of one QIE in US dollars, for the dollar total on the balance screens. DISPLAY ONLY (it never
 * feeds a payment amount). `{ available: true, answer, decimals, source, ageSeconds }` (the QIE oracle when fresh and within 5% of
 * QIEDEX, otherwise QIEDEX) or `{ available: false, reason }`: the screens then show the QIE amount and "USD value unavailable".
 * `answer` is a decimal string scaled by 10^decimals, never a float.
 */
export const GET = handler({
  name: 'price.qie',
  auth: 'user',
  rateLimit: { limit: 60, windowSeconds: 60, by: 'user' },
  async run({ deps }) {
    return { body: await deps.qiePrice() };
  },
});
