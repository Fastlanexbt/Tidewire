import { z } from 'zod';

/** The tabs of the Individual's history page. */
export const HISTORY_FILTERS = ['all', 'sent', 'received', 'requests'] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

export const historyQuery = z.object({
  filter: z.enum(HISTORY_FILTERS).default('all'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** Opaque: the `nextCursor` of the previous page. */
  cursor: z.string().max(80).optional(),
});

export type HistoryQuery = z.output<typeof historyQuery>;
