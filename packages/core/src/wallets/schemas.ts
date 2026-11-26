import { getAddress, isAddress } from 'viem';
import { z } from 'zod';

/** An EVM address in any case; transformed to its EIP-55 checksummed form. */
export const addressSchema = z
  .string()
  .trim()
  .refine((v) => isAddress(v, { strict: false }), 'Enter a valid wallet address (0x…)')
  .transform((v) => getAddress(v));

const signature = z
  .string()
  .regex(/^0x[0-9a-fA-F]+$/, 'Must be a hex signature')
  .min(132)
  .max(2000);
const nonce = z.string().regex(/^[a-zA-Z0-9]{16,64}$/, 'Invalid nonce');

export const challengeBody = z.object({ address: addressSchema }).strict();

export const walletLoginBody = z.object({ address: addressSchema, signature, nonce }).strict();

export const linkWalletBody = z
  .object({
    address: addressSchema,
    signature,
    nonce,
    label: z.string().trim().min(1, 'Give the wallet a name').max(60),
    isReceiving: z.boolean().optional(),
  })
  .strict();

export const patchWalletBody = z
  .object({
    label: z.string().trim().min(1).max(60).optional(),
    isReceiving: z.literal(true, 'Choose the wallet that should receive payments').optional(),
  })
  .strict()
  .refine((v) => v.label !== undefined || v.isReceiving !== undefined, 'Nothing to change');

export type LinkWalletBody = z.output<typeof linkWalletBody>;
export type PatchWalletBody = z.output<typeof patchWalletBody>;
