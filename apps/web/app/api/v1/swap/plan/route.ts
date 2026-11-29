import { addressSchema } from '@tidewire/core';
import { z } from 'zod';
import { handler } from '@/lib/api';

const query = z.object({
  /** The asset given and the asset wanted: ids from the pair list (QIE, QUSDC). */
  from: z.string().regex(/^[A-Z0-9]{2,10}$/, 'from must be an asset id'),
  to: z.string().regex(/^[A-Z0-9]{2,10}$/, 'to must be an asset id'),
  /** How much is given, in base units (a whole number). */
  amountIn: z
    .string()
    .regex(/^[0-9]{1,36}$/, 'amountIn must be a whole number of base units')
    .transform((v) => BigInt(v)),
  /** The person's own wallet: it signs the swap and receives the result. */
  wallet: addressSchema,
  slippageBps: z
    .string()
    .regex(/^[0-9]{1,4}$/, 'slippageBps must be a whole number')
    .transform((v) => Number(v))
    .optional(),
});

/**
 * GET /api/v1/swap/plan?from=&to=&amountIn=&wallet=&slippageBps=: the swap a signed-in person (an Individual or a Business) can
 * sign, in either direction of a listed pair, or why not (`{ available: false, reason, message }`, a normal answer, not an error).
 * The tokens, the QIEDEX router and the destination wallet are fixed by Tidewire; the transaction (and the approval, from a token)
 * is re-checked field by field against what was asked; a price impact over 3% is refused. Rate limited per person because every call
 * asks QIEDEX.
 */
export const GET = handler({
  name: 'swap.plan',
  auth: 'user',
  rateLimit: { limit: 30, windowSeconds: 60, by: 'user' },
  query,
  async run({ query: q, deps }) {
    return {
      body: await deps.swapPlan({
        from: q.from,
        to: q.to,
        amountInUnits: q.amountIn,
        wallet: q.wallet,
        slippageBps: q.slippageBps,
      }),
    };
  },
});
