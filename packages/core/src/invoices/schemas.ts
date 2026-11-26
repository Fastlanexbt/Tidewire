import { z } from 'zod';
import { customerFields } from '../customers/schemas';
import { AmountParseError, parseAmount } from '../money';
import { InvoiceNumberError, parseQuantityMilli, parseTaxRateBps } from './parse';

/** Invoice input (API_SPECIFICATION §5). Quantities, prices and rates arrive as decimal strings and leave as integers. */

const lineItem = z
  .object({
    description: z.string().trim().min(1, 'Describe this line').max(200),
    quantity: z
      .string()
      .trim()
      .transform((v, ctx) => {
        try {
          return parseQuantityMilli(v);
        } catch (e) {
          if (e instanceof InvoiceNumberError) {
            ctx.addIssue({ code: 'custom', message: e.message });
            return z.NEVER;
          }
          throw e;
        }
      }),
    unitPrice: z
      .string()
      .trim()
      .max(40, 'Enter a smaller price')
      .transform((v, ctx) => {
        try {
          return parseAmount(v);
        } catch (e) {
          if (e instanceof AmountParseError) {
            ctx.addIssue({ code: 'custom', message: e.message });
            return z.NEVER;
          }
          throw e;
        }
      }),
  })
  .strict()
  .transform((l) => ({
    description: l.description,
    quantityMilli: l.quantity,
    unitPriceUnits: l.unitPrice,
  }));

const money = (fallback: string) =>
  z
    .string()
    .trim()
    .max(40)
    .default(fallback)
    .transform((v, ctx) => {
      try {
        return parseAmount(v === '' ? fallback : v);
      } catch (e) {
        if (e instanceof AmountParseError) {
          ctx.addIssue({ code: 'custom', message: e.message });
          return z.NEVER;
        }
        throw e;
      }
    });

const rate = z
  .string()
  .trim()
  .default('0')
  .transform((v, ctx) => {
    try {
      return parseTaxRateBps(v);
    } catch (e) {
      if (e instanceof InvoiceNumberError) {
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

export const createInvoiceBody = z
  .object({
    customerId: z.string().trim().min(1).max(40).optional(),
    customer: z.object(customerFields).strict().optional(),
    issueDate: z.coerce.date({ error: 'Choose the issue date' }),
    dueDate: z.coerce.date({ error: 'Choose the due date' }),
    lineItems: z.array(lineItem).min(1, 'Add at least one line').max(50),
    discount: money('0'),
    taxRate: rate,
    notes: optionalText(1000),
    footer: optionalText(500),
  })
  .strict()
  .refine((v) => (v.customerId === undefined) !== (v.customer === undefined), {
    message: 'Choose a customer or add a new one',
    path: ['customerId'],
  })
  .refine((v) => v.dueDate.getTime() >= v.issueDate.getTime(), {
    message: 'The due date cannot be before the issue date',
    path: ['dueDate'],
  });

export const sendInvoiceBody = z
  .object({ message: optionalText(1000) })
  .strict()
  .default({});

export const listInvoicesQuery = z.object({
  /** Comma-separated InvoiceStatus values. */
  status: z.string().max(100).optional(),
  customerId: z.string().max(40).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(40).optional(),
});

export type CreateInvoiceBody = z.output<typeof createInvoiceBody>;
export type SendInvoiceBody = z.output<typeof sendInvoiceBody>;
export type ListInvoicesQuery = z.output<typeof listInvoicesQuery>;
