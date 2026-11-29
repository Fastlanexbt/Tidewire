import Link from 'next/link';
import { HistoryHeading } from '@/components/history/history-row';
import { HistoryRow } from '@/components/history/history-row';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState } from '@/components/ui/empty-state';
import type { HistoryEntryView } from '@/lib/api';

/** The last five items of the history query, with a link to all of it. Empty: a calm sentence and the two obvious next steps. */
export function RecentActivity({ entries }: { entries: HistoryEntryView[] }) {
  return (
    <section aria-labelledby="recent" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent" className="text-h2 font-semibold text-text">
          Recent activity
        </h2>
        <Link
          href="/app/history"
          className="inline-flex min-h-11 items-center font-medium text-brand-600 underline underline-offset-4"
        >
          View all
        </Link>
      </div>
      {entries.length === 0 ? (
        <EmptyState
          title="No activity yet"
          description="Payments you send, payments you receive and requests you create will show up here."
          action={
            <div className="flex flex-col gap-3 sm:flex-row">
              <ButtonLink href="/send" className="w-full sm:w-auto">
                Send money
              </ButtonLink>
              <ButtonLink href="/receive" variant="secondary" className="w-full sm:w-auto">
                Receive money
              </ButtonLink>
            </div>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-card border border-border bg-surface">
          <HistoryHeading />
          <ul className="divide-y divide-border">
            {entries.map((entry) => (
              <HistoryRow key={entry.key} entry={entry} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
