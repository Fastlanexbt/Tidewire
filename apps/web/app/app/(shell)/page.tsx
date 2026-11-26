import { DASHBOARD_RANGES } from '@tidewire/core';
import type { DashboardRange } from '@tidewire/core';
import type { Metadata } from 'next';
import { DashboardPage } from '@/components/dashboard/dashboard-view';
import { ErrorState } from '@/components/ui/empty-state';
import { loadDashboard } from '@/lib/api/dashboard';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Overview' };
export const dynamic = 'force-dynamic';

const isRange = (value: string | undefined): value is DashboardRange =>
  value !== undefined && Object.keys(DASHBOARD_RANGES).includes(value);

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const [{ range }, signedIn] = await Promise.all([searchParams, requireUser()]);
  if (!signedIn.ctx || !signedIn.active) {
    return <ErrorState title="No organization" description="Create an organization first." />;
  }
  const view = await loadDashboard(signedIn.ctx, isRange(range) ? range : '30d');
  return <DashboardPage view={view} organizationName={signedIn.active.org.name} />;
}
