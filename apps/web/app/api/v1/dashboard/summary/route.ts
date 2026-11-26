import { DASHBOARD_RANGES } from '@tidewire/core';
import { z } from 'zod';
import { handler } from '@/lib/api';
import { loadDashboard } from '@/lib/api/dashboard';

const query = z.object({
  range: z.enum(Object.keys(DASHBOARD_RANGES) as ['7d', '30d', '90d']).default('30d'),
});

/**
 * GET /api/v1/dashboard/summary?range=7d|30d|90d: collected, paid out and fees for the range (exact sums of completed
 * payments), counts, outstanding invoices, a per-day volume series, the wallets' balances read from the chain, and the
 * latest payments. A balance the chain could not give is null, never zero.
 */
export const GET = handler({
  name: 'dashboard.summary',
  auth: 'org',
  permission: 'payments:read',
  query,
  async run({ ctx, query: q }) {
    return { body: await loadDashboard(ctx, q.range) };
  },
});
