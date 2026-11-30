'use client';

import type { HistoryFilter } from '@tidewire/core';
import { useState } from 'react';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { buttonClass } from '@/components/ui/button-styles';
import { api, errorMessage } from '@/lib/api-client';
import type { HistoryPageView } from '@/lib/api';
import { useConfirmingEntries } from '@/lib/confirm/use-confirming-entries';
import { EMPTY_TEXT, HISTORY_PAGE_SIZE } from './history-labels';
import { HistoryHeading, HistoryRow } from './history-row';

/**
 * The list under the tabs: the first page comes from the server (so it is on screen with the page), "Load more" fetches the
 * next 20 from /api/v1/history. The parent keys this component by filter, so changing tab starts a fresh list.
 */
export function HistoryView({
  filter,
  initial,
}: {
  filter: HistoryFilter;
  initial: HistoryPageView;
}) {
  const [rows, setRows] = useState(initial.data);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Rows that say "Confirming on QIE" are checked every few seconds and turn Completed (or Failed) on their own.
  const progress = useConfirmingEntries(rows, setRows);

  async function loadMore() {
    if (!nextCursor || loading) return;
    setLoading(true);
    setError(null);
    try {
      const page = await api.get<HistoryPageView>(
        `/api/v1/history?filter=${filter}&limit=${HISTORY_PAGE_SIZE}&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setRows((current) => [
        ...current,
        ...page.data.filter((e) => !current.some((c) => c.key === e.key)),
      ]);
      setNextCursor(page.nextCursor);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  if (rows.length === 0) {
    const text = EMPTY_TEXT[filter];
    return <EmptyState title={text.title} description={text.description} />;
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-card border border-border bg-surface">
        <HistoryHeading />
        <ul className="divide-y divide-border">
          {rows.map((entry) => (
            <HistoryRow key={entry.key} entry={entry} progress={progress[entry.key]} />
          ))}
        </ul>
      </div>
      <div aria-live="polite" className="flex flex-col items-center gap-3">
        {error ? <ErrorState description={error} /> : null}
        {nextCursor ? (
          <button
            type="button"
            disabled={loading}
            aria-busy={loading}
            onClick={() => void loadMore()}
            className={buttonClass({
              variant: 'secondary',
              size: 'lg',
              className: 'w-full sm:w-auto',
            })}
          >
            {loading ? 'Loading…' : 'Load more'}
          </button>
        ) : (
          <p className="text-caption text-text-muted">That is everything.</p>
        )}
      </div>
    </div>
  );
}
