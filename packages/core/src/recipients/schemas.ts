import { z } from 'zod';
import { countrySchema } from '../accounts/schemas';
import { addressSchema } from '../wallets/schemas';

/** Recipient input (API_SPECIFICATION §4). The wallet address is validated and transformed to EIP-55 checksum form. */

const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalEmail = z.preprocess(
  blankToUndefined,
  z.string().trim().max(254).email('Enter a valid email address').optional(),
);
const optionalCountry = z.preprocess(blankToUndefined, countrySchema.optional());
const optionalNotes = z.preprocess(blankToUndefined, z.string().trim().max(500).optional());

const name = z.string().trim().min(1, 'Enter a name').max(120);
const type = z.enum(['INDIVIDUAL', 'BUSINESS'], { error: 'Choose a type' });

export const createRecipientBody = z
  .object({
    type,
    name,
    email: optionalEmail,
    country: optionalCountry,
    walletAddress: addressSchema,
    notes: optionalNotes,
  })
  .strict();

/**
 * Any subset of the fields, or `restore: true` to bring an archived recipient back. Fields that are sent as an
 * empty string are cleared (set to null); fields that are left out are untouched.
 */
export const patchRecipientBody = z
  .object({
    type: type.optional(),
    name: name.optional(),
    email: z.union([z.literal(''), optionalEmail]).optional(),
    country: z.union([z.literal(''), optionalCountry]).optional(),
    walletAddress: addressSchema.optional(),
    notes: z.union([z.literal(''), optionalNotes]).optional(),
    restore: z.literal(true).optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');

export const listRecipientsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  /** `active` (default) or `archived`. */
  status: z.enum(['active', 'archived']).default('active'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(40).optional(),
});

export type CreateRecipientBody = z.output<typeof createRecipientBody>;
export type PatchRecipientBody = z.output<typeof patchRecipientBody>;
export type ListRecipientsQuery = z.output<typeof listRecipientsQuery>;
