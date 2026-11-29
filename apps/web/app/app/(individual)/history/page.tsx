import { listHistory } from '@tidewire/core';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { HistoryTabs } from '@/components/history/history-tabs';
import { HISTORY_PAGE_SIZE, parseHistoryFilter } from '@/components/history/history-labels';
import { HistoryView } from '@/components/history/history-view';
import { ErrorState } from '@/components/ui/empty-state';
import { toHistoryPageView } from '@/lib/api';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'History' };
export const dynamic = 'force-dynamic';

/**
 * /app/history (Individual accounts): everything the account sent, received and requested, newest first, 20 at a time.
 * Server-rendered: the tab is in the address (?filter=), the first page is read here (restricted to the person's own
 * organization), and "Load more" fetches the rest. The layout around it has already sent a Business account to /app.
 */
export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string | string[] }>;
}) {
  const filter = parseHistoryFilter((await searchParams).filter);
  const { ctx } = await requireUser();
  if (!ctx) {
    return <ErrorState title="No account" description="Sign out and register again." />;
  }
  const page = toHistoryPageView(await listHistory(ctx, { filter, limit: HISTORY_PAGE_SIZE }));
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Activity"
        title="History"
        description="What you sent, received and requested, newest first."
      />
      <HistoryTabs current={filter} />
      <HistoryView key={filter} filter={filter} initial={page} />
    </div>
  );
}
