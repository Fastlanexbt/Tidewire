import { z } from 'zod';
import { reportTxBody } from '../payments/payout-schemas';
import { MAX_BATCH_ROWS } from './validate';

/** Input for the batch endpoints (API_SPECIFICATION §8). The rows are text: the server parses and checks every one again. */

const text = (max: number) => z.string().max(max);

export const createBatchBody = z
  .object({
    name: z.string().trim().min(1, 'Give the batch a name').max(120),
    fileName: z.string().trim().min(1).max(200),
    rows: z
      .array(
        z
          .object({
            name: text(300),
            email: text(300).optional(),
            wallet: text(100),
            amount: text(60),
            reference: text(400).optional(),
          })
          .strict(),
      )
      .min(1, 'There are no payments to send')
      .max(MAX_BATCH_ROWS, `A batch can have at most ${MAX_BATCH_ROWS} payments`),
  })
  .strict();

export const submitBatchBody = reportTxBody;

export const listBatchesQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  cursor: z.string().max(40).optional(),
});

export type CreateBatchBody = z.output<typeof createBatchBody>;
export type ListBatchesQuery = z.output<typeof listBatchesQuery>;
