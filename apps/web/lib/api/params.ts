import { z } from 'zod';

/** `{ id }` in the path: a cuid, so short and plain. Anything else never reaches the database. */
export const idParams = z.object({ id: z.string().trim().min(1).max(40) });
