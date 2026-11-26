import { addressSchema } from '@tidewire/core';
import { z } from 'zod';
import { handler } from '@/lib/api';

const query = z.object({
  /** How much of the settlement token the payer is short of, in base units (a whole number). */
  amountOut: z
    .string()
    .regex(/^[0-9]{1,18}$/, 'amountOut must be a whole number of base units')
    .transform((v) => BigInt(v)),
  /** The payer's wallet: it signs the swap and receives the QUSDC. */
  from: addressSchema,
});

/**
 * GET /api/v1/public/swap/pay-with-qie?amountOut=&from=: the swap a payer who is short of QUSDC can sign to buy EXACTLY
 * that shortfall with QIE, or why not (`{ available: false, reason, message }`, a normal answer, not an error). The token,
 * the QIEDEX router and the destination wallet are fixed by Tidewire; the transaction is re-checked field by field against
 * what was asked; a price impact over 3% is refused. Nobody is signed in on a public checkout, so it is rate limited per IP.
 */
export const GET = handler({
  name: 'swap.payWithQie',
  auth: 'public',
  rateLimit: { limit: 20, windowSeconds: 60 },
  query,
  async run({ query: q, deps }) {
    return { body: await deps.payWithQie({ amountOutUnits: q.amountOut, payer: q.from }) };
  },
});
