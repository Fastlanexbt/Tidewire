'use client';

import Link from 'next/link';
import { useState } from 'react';
import { HistoryRow } from '@/components/history/history-row';
import { ButtonLink } from '@/components/ui/button-link';
import type { HistoryEntryView } from '@/lib/api';
import { useConfirmingEntries } from '@/lib/confirm/use-confirming-entries';

/**
 * The last five items of the history query, with a link to all of it, as plain rows under the heading (no box). Empty: a calm
 * sentence and the two obvious next steps. A row that says "Confirming on QIE" is checked every few seconds and turns
 * Completed on its own (no reload); when nothing is confirming nothing is requested.
 */
export function RecentActivity({ entries: initial }: { entries: HistoryEntryView[] }) {
  const [entries, setEntries] = useState(initial);
  const [seen, setSeen] = useState(initial);
  // A new server render (navigating back, router.refresh) brings fresh rows: take them (React's "adjust state when a prop
  // changes" pattern: during render, guarded, not in an effect).
  if (seen !== initial) {
    setSeen(initial);
    setEntries(initial);
  }
  const progress = useConfirmingEntries(entries, setEntries);
  return (
    <section aria-labelledby="recent" className="space-y-2">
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
        <div className="border-y border-border py-8 text-center">
          <p className="text-body-lg font-semibold text-text">No activity yet</p>
          <p className="mx-auto mt-1 max-w-sm text-body text-text-muted">
            Payments you send, payments you receive and requests you create will show up here.
          </p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <ButtonLink href="/send" className="w-full sm:w-auto">
              Send money
            </ButtonLink>
            <ButtonLink href="/receive" variant="secondary" className="w-full sm:w-auto">
              Receive money
            </ButtonLink>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {entries.map((entry) => (
            <HistoryRow key={entry.key} entry={entry} progress={progress[entry.key]} />
          ))}
        </ul>
      )}
    </section>
  );
}
