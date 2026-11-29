import { z } from 'zod';
import { isCountryCode } from '../identity/countries';
import { validateHandle } from '../identity/handles';
import { parseAmount } from '../money';

/** Signup and organization input (ACCOUNT_TYPES.md §1, §2, §7). Global is post-hackathon: not accepted. */

export const countrySchema = z
  .string()
  .trim()
  .length(2, 'Choose a country')
  .refine(isCountryCode, 'Choose a country')
  .transform((v) => v.toUpperCase());

export const personNameSchema = z.string().trim().min(2, 'Enter your name').max(80);

export const handleSchema = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    const check = validateHandle(value);
    if (!check.ok) ctx.addIssue({ code: 'custom', message: check.message });
  })
  .transform((value) => {
    const check = validateHandle(value);
    return check.ok ? check.handle : value;
  });

// The country is optional here: the email-code signup does not ask for one. The password signup (below) still requires it.
const individual = z.object({
  accountType: z.literal('INDIVIDUAL'),
  country: countrySchema.optional(),
  handle: handleSchema,
});

const business = z.object({
  accountType: z.literal('BUSINESS'),
  country: countrySchema.optional(),
  businessName: z.string().trim().min(2, 'Enter your business name').max(100),
});

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address'));

/** Typed as a plain string: the password POLICY (length, common passwords) is checked by `passwordProblem`. */
export const passwordSchema = z.string().min(1, 'Enter a password').max(128);

const credentials = { name: personNameSchema, email: emailSchema, password: passwordSchema };

/** Body of POST /api/v1/signup: who they are, how they sign in, and what kind of account they want. */
export const signupBody = z.discriminatedUnion('accountType', [
  individual.extend({ ...credentials, country: countrySchema }),
  business.extend({ ...credentials, country: countrySchema }),
]);
export type SignupBody = z.output<typeof signupBody>;

/** Details collected at registration (the person's own name and email are Better Auth's fields). */
export const signupDetailsSchema = z.discriminatedUnion('accountType', [individual, business]);
export type SignupDetails = z.output<typeof signupDetailsSchema>;

/**
 * Body of POST /api/v1/signup/complete: the setup step after the first email code ("How will you use Tidewire?"): the account
 * type, the person's name, the business name for a Business or the @handle for an Individual. (It is also the recovery path for
 * a password signup that somehow has no organization.) The name is optional only because those older accounts already have one.
 */
export const signupCompleteBody = z.discriminatedUnion('accountType', [
  individual.extend({ name: personNameSchema.optional() }),
  business.extend({ name: personNameSchema.optional() }),
]);

export const createOrgBody = z
  .object({
    name: z.string().trim().min(2, 'Enter a name').max(100),
    country: countrySchema.optional(),
  })
  .strict();

export const patchMeBody = z.object({ name: personNameSchema }).strict();

export const activeOrgBody = z.object({ orgId: z.string().min(1).max(64) }).strict();

export const patchOrgBody = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    country: countrySchema.optional(),
    invoicePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/, 'Use 2 to 8 letters or numbers')
      .optional(),
    /** A decimal string such as "500.00", or null to turn approvals off. */
    approvalThreshold: z
      .string()
      .trim()
      .refine((v) => {
        try {
          return parseAmount(v) > 0n;
        } catch {
          return false;
        }
      }, 'Enter an amount greater than 0, for example 500.00')
      .nullable()
      .optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to change');

export type PatchOrgBody = z.output<typeof patchOrgBody>;

export const handleParam = z.object({ handle: z.string().trim().min(1).max(40) });
