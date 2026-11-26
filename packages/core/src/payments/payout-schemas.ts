import { z } from 'zod';
import { AmountParseError, parseAmount } from '../money';
import { isBytes32 } from './ref';

/** Input for the payout endpoints (API_SPECIFICATION §7). Amounts arrive as decimal strings and leave as bigint. */

const amount = z
  .string()
  .trim()
  .max(40, 'Enter a smaller amount')
  .transform((value, ctx) => {
    try {
      const units = parseAmount(value);
      if (units <= 0n) {
        ctx.addIssue({ code: 'custom', message: 'Enter an amount greater than zero' });
        return z.NEVER;
      }
      return units;
    } catch (e) {
      if (e instanceof AmountParseError) {
        ctx.addIssue({ code: 'custom', message: e.message });
        return z.NEVER;
      }
      throw e;
    }
  });

const recipientId = z.string().trim().min(1, 'Choose a recipient').max(40);

export const quotePayoutBody = z.object({ recipientId, amount }).strict();

export const createPayoutBody = z
  .object({
    recipientId,
    amount,
    description: z
      .string()
      .trim()
      .max(200, 'Keep the description under 200 characters')
      .optional()
      .transform((v) => (v ? v : undefined)),
  })
  .strict();

export const reportTxBody = z
  .object({
    txHash: z.string().trim().refine(isBytes32, 'That is not a valid Transaction ID'),
  })
  .strict();

export const listPaymentsQuery = z.object({
  direction: z.enum(['IN', 'OUT']).optional(),
  kind: z.string().max(40).optional(),
  /** Comma-separated statuses, for example `SETTLING,COMPLETED`. */
  status: z.string().max(200).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(40).optional(),
});

export type QuotePayoutBody = z.output<typeof quotePayoutBody>;
export type CreatePayoutBody = z.output<typeof createPayoutBody>;
export type ListPaymentsQuery = z.output<typeof listPaymentsQuery>;
