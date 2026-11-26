import { z } from 'zod';
import { countrySchema } from '../accounts/schemas';

/** Customers (API_SPECIFICATION §5): the people and companies an organization invoices. Created inline in the invoice form. */

const blank = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const customerFields = {
  name: z.string().trim().min(1, 'Enter the customer name').max(120),
  email: z.preprocess(
    blank,
    z.string().trim().max(254).email('Enter a valid email address').optional(),
  ),
  country: z.preprocess(blank, countrySchema.optional()),
  type: z.enum(['INDIVIDUAL', 'BUSINESS']).default('BUSINESS'),
  addressLine: z.preprocess(blank, z.string().trim().max(200).optional()),
  taxId: z.preprocess(blank, z.string().trim().max(60).optional()),
};

export const createCustomerBody = z.object(customerFields).strict();

export const listCustomersQuery = z.object({
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type CreateCustomerBody = z.output<typeof createCustomerBody>;
export type ListCustomersQuery = z.output<typeof listCustomersQuery>;
