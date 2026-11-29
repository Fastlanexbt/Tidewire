import { z } from 'zod';

/** "Who are you sending to?": a @handle (with or without the @) or a wallet address, as the person typed it. */
export const sendTargetBody = z
  .object({
    to: z.string().trim().min(1, 'Enter a @handle or a wallet address').max(80),
  })
  .strict();

export type SendTargetBody = z.output<typeof sendTargetBody>;
