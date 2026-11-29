import type { HistoryFilter } from '@tidewire/core';
import Link from 'next/link';
import { historyHref, HISTORY_TABS } from './history-labels';

/**
 * All | Sent | Received | Requests. Each tab is a link to /app/history?filter=…, so the server renders the right list
 * (nothing flashes), Back works, and a tab can be shared. The current one is marked with aria-current. Tabs wrap onto a
 * second line on a very narrow phone instead of scrolling sideways.
 */
export function HistoryTabs({ current }: { current: HistoryFilter }) {
  return (
    <nav aria-label="Filter history">
      <ul className="flex flex-wrap gap-2">
        {HISTORY_TABS.map((tab) => {
          const active = tab.id === current;
          return (
            <li key={tab.id}>
              <Link
                href={historyHref(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-5 text-body font-medium ${
                  active
                    ? 'border-brand-900 bg-brand-900 text-text-inverse'
                    : 'border-border-strong bg-surface text-text hover:bg-surface-2'
                }`}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
