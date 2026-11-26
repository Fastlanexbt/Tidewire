import { z } from 'zod';
import { AmountParseError, parseAmount } from '../money';

/** Payment links (API_SPECIFICATION §6): a fixed amount anyone can pay, once or many times. */

const amount = z
  .string()
  .trim()
  .max(40, 'Enter a smaller amount')
  .transform((v, ctx) => {
    try {
      const units = parseAmount(v);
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

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(max).optional(),
  );

const optionalDate = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z.coerce.date({ error: 'Choose a valid expiry date' }).optional(),
);

export const createLinkBody = z
  .object({
    title: z.string().trim().min(1, 'Give the link a title').max(120),
    description: optionalText(500),
    amount,
    singleUse: z.boolean().default(true),
    expiresAt: optionalDate,
  })
  .strict();

export const patchLinkBody = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.union([z.literal(''), optionalText(500)]).optional(),
    expiresAt: z.union([z.null(), optionalDate]).optional(),
    status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');

export const listLinksQuery = z.object({
  status: z.enum(['ACTIVE', 'PAID', 'EXPIRED', 'DISABLED']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(40).optional(),
});

export type CreateLinkBody = z.output<typeof createLinkBody>;
export type PatchLinkBody = z.output<typeof patchLinkBody>;
export type ListLinksQuery = z.output<typeof listLinksQuery>;
