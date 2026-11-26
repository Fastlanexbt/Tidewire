/**
 * The /app/payments filters and how they become a query for the list and the CSV export. Pure, so it is unit-tested.
 * Dates are whole UTC days (the app shows every time in UTC).
 */

export type Direction = 'ALL' | 'IN' | 'OUT';

export const STATUS_GROUPS = [
  {
    id: 'progress',
    label: 'In progress',
    statuses: [
      'AWAITING_FUNDING',
      'PENDING_APPROVAL',
      'SETTLING',
      'SETTLED_ON_CHAIN',
      'PAYOUT_PROCESSING',
    ],
  },
  { id: 'completed', label: 'Completed', statuses: ['COMPLETED'] },
  { id: 'failed', label: 'Failed or under review', statuses: ['FAILED', 'UNDER_REVIEW'] },
  { id: 'closed', label: 'Cancelled or expired', statuses: ['CANCELLED', 'EXPIRED'] },
] as const;

export type StatusGroupId = (typeof STATUS_GROUPS)[number]['id'];

export interface PaymentFilters {
  direction: Direction;
  groups: StatusGroupId[];
  /** `YYYY-MM-DD` or empty. */
  from: string;
  to: string;
  q: string;
}

export const NO_FILTERS: PaymentFilters = { direction: 'ALL', groups: [], from: '', to: '', q: '' };

export const hasFilters = (f: PaymentFilters): boolean =>
  f.direction !== 'ALL' || f.groups.length > 0 || f.from !== '' || f.to !== '' || f.q.trim() !== '';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The query string (without `?`) for `/api/v1/payments` or `/api/v1/payments/export.csv`. */
export function toQuery(
  f: PaymentFilters,
  extra: Record<string, string | number | undefined> = {},
): string {
  const params = new URLSearchParams();
  if (f.direction !== 'ALL') params.set('direction', f.direction);
  const statuses = STATUS_GROUPS.filter((g) => f.groups.includes(g.id)).flatMap((g) => g.statuses);
  if (statuses.length > 0) params.set('status', statuses.join(','));
  if (ISO_DAY.test(f.from)) params.set('from', `${f.from}T00:00:00.000Z`);
  if (ISO_DAY.test(f.to)) params.set('to', `${f.to}T23:59:59.999Z`);
  if (f.q.trim() !== '') params.set('q', f.q.trim());
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params.toString();
}
