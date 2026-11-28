'use client';

import { useEffect, useRef, useState } from 'react';
import { PageHeader } from '@/components/app/page-header';
import { StatusBadge } from '@/components/app/status-badge';
import type { PaymentStatus } from '@/components/app/status-badge';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { Button, TextField } from '@/components/ui/primitives';
import { RowButton, Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api-client';
import type { PaymentDetailView, PaymentView } from '@/lib/api';
import { formatDateTimeUtc } from '@/lib/format';
import { hasFilters, NO_FILTERS, STATUS_GROUPS, toQuery } from './filters';
import type { Direction, PaymentFilters, StatusGroupId } from './filters';
import { PaymentDrawer } from './payment-drawer';

interface Page {
  data: PaymentView[];
  nextCursor: string | null;
}

const POLL_MS = 3000;
const TABS: { id: Direction; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'IN', label: 'Incoming' },
  { id: 'OUT', label: 'Outgoing' },
];

/** Newest first, merged by id: refreshed rows update in place, new ones are added, loaded-more rows are kept. */
function merge(current: PaymentView[], fresh: PaymentView[]): PaymentView[] {
  const byId = new Map(fresh.map((p) => [p.id, p]));
  const updated = current.map((p) => byId.get(p.id) ?? p);
  const known = new Set(current.map((p) => p.id));
  const added = fresh.filter((p) => !known.has(p.id));
  return [...added, ...updated];
}

const typeOf = (p: PaymentView) =>
  p.kind === 'BATCH_PAYOUT' ? 'Batch payout' : p.direction === 'IN' ? 'Incoming' : 'Outgoing';

/**
 * /app/payments: everything the organization sent and received. Tabs (All / Incoming / Outgoing), filters (status, dates),
 * search over names, the reference and the Transaction ID, a detail drawer per payment, and a CSV export of exactly what
 * the filters select. While any row is "Confirming on QIE" the list refreshes every 3 seconds.
 */
export function PaymentsView({ initial }: { initial: Page }) {
  const [filters, setFilters] = useState<PaymentFilters>(NO_FILTERS);
  const [rows, setRows] = useState(initial.data);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const latest = useRef(0);
  const firstRun = useRef(true);

  // A filter change reloads from the start (search waits for a pause in typing).
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const ticket = ++latest.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const page = await api.get<Page>(`/api/v1/payments?${toQuery(filters, { limit: 25 })}`);
        if (ticket !== latest.current) return;
        setRows(page.data);
        setNextCursor(page.nextCursor);
      } catch (e) {
        if (ticket === latest.current) setError(errorMessage(e));
      } finally {
        if (ticket === latest.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [filters]);

  const anySettling = rows.some((r) => r.status === 'SETTLING');
  useEffect(() => {
    if (!anySettling) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const page = await api.get<Page>(`/api/v1/payments?${toQuery(filters, { limit: 25 })}`);
        if (!cancelled) setRows((current) => merge(current, page.data));
      } catch {
        // A missed poll is harmless; the next one tries again.
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [anySettling, filters]);

  async function loadMore() {
    if (!nextCursor) return;
    setLoading(true);
    setError(null);
    try {
      const page = await api.get<Page>(
        `/api/v1/payments?${toQuery(filters, { limit: 25, cursor: nextCursor })}`,
      );
      setRows((current) => [
        ...current,
        ...page.data.filter((p) => !current.some((c) => c.id === p.id)),
      ]);
      setNextCursor(page.nextCursor);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  /** The drawer saw a newer version of a payment (it polls, or the person cancelled it): update its row. */
  function changed(detail: PaymentDetailView) {
    setRows((current) => current.map((r) => (r.id === detail.id ? { ...r, ...detail } : r)));
  }

  const toggleGroup = (id: StatusGroupId) =>
    setFilters((f) => ({
      ...f,
      groups: f.groups.includes(id) ? f.groups.filter((g) => g !== id) : [...f.groups, id],
    }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Activity"
        title="Payments"
        description="Everything you send and receive, with its status."
        action={
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/v1/payments/export.csv?${toQuery(filters)}`}
              className="inline-flex h-10 items-center justify-center rounded-button border border-border-strong bg-surface px-4 text-body font-semibold text-text transition-colors hover:bg-surface-2"
            >
              Export CSV
            </a>
            <ButtonLink href="/app/payments/new">Send payment</ButtonLink>
          </div>
        }
      />

      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={filters.direction === t.id}
            onClick={() => setFilters((f) => ({ ...f, direction: t.id }))}
            className={`h-9 rounded-full border px-4 text-body font-medium ${
              filters.direction === t.id
                ? 'border-brand-900 bg-brand-900 text-text-inverse'
                : 'border-border-strong bg-surface text-text hover:bg-surface-2'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 rounded-card border border-border bg-surface p-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <TextField
          label="Search"
          type="search"
          placeholder="Name, reference or Transaction ID"
          autoComplete="off"
          value={filters.q}
          onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
        />
        <TextField
          label="From"
          type="date"
          value={filters.from}
          max={filters.to || undefined}
          onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
        />
        <TextField
          label="To"
          type="date"
          value={filters.to}
          min={filters.from || undefined}
          onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
        />
        <fieldset className="lg:col-span-3">
          <legend className="mb-1.5 text-body font-medium text-text">Status</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {STATUS_GROUPS.map((g) => (
              <label
                key={g.id}
                className="flex cursor-pointer items-center gap-2 text-body text-text"
              >
                <input
                  type="checkbox"
                  className="size-4"
                  checked={filters.groups.includes(g.id)}
                  onChange={() => toggleGroup(g.id)}
                />
                {g.label}
              </label>
            ))}
            {hasFilters(filters) ? (
              <button
                type="button"
                className="text-body font-medium text-brand-600 underline underline-offset-4"
                onClick={() => setFilters(NO_FILTERS)}
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </fieldset>
      </div>

      <div aria-live="polite" aria-busy={loading}>
        {error ? <ErrorState description={error} /> : null}
        {!error && rows.length === 0 && !loading ? (
          hasFilters(filters) ? (
            <EmptyState
              title="No payments match"
              description="Try a different search or clear the filters."
              action={
                <Button full={false} variant="secondary" onClick={() => setFilters(NO_FILTERS)}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No payments yet"
              description="Payments you send and receive will be listed here, and each one opens in a detail panel."
              action={<ButtonLink href="/app/payments/new">Send payment</ButtonLink>}
            />
          )
        ) : null}
        {rows.length > 0 ? (
          <Table caption="Payments">
            <THead>
              <tr>
                <Th>Date</Th>
                <Th>Counterparty</Th>
                <Th>Type</Th>
                <Th>Status</Th>
                <Th numeric>Amount</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((p) => (
                <Tr key={p.id}>
                  <Td label="Date">
                    <span className="whitespace-nowrap text-text-muted">
                      {formatDateTimeUtc(p.createdAt)}
                    </span>
                  </Td>
                  <Td primary>
                    <RowButton
                      onClick={(event) => {
                        opener.current = event.currentTarget;
                        setOpenId(p.id);
                      }}
                    >
                      {p.counterparty ?? (p.direction === 'IN' ? 'Incoming payment' : 'Payment')}
                    </RowButton>
                    {p.description ? (
                      <span className="block text-caption text-text-muted">{p.description}</span>
                    ) : null}
                  </Td>
                  <Td label="Type">
                    <span className="whitespace-nowrap text-text-muted">{typeOf(p)}</span>
                  </Td>
                  <Td label="Status">
                    <StatusBadge status={p.status as PaymentStatus} />
                  </Td>
                  <Td numeric label="Amount">
                    <span
                      className={`whitespace-nowrap ${p.direction === 'IN' ? 'text-success-600' : ''}`}
                    >
                      {p.direction === 'IN' ? '+' : '−'}
                      {p.amount.display} USD
                    </span>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        ) : null}
      </div>

      {nextCursor ? (
        <div className="flex justify-center">
          <Button full={false} variant="secondary" busy={loading} onClick={() => void loadMore()}>
            Load more
          </Button>
        </div>
      ) : null}

      <PaymentDrawer paymentId={openId} onClose={() => setOpenId(null)} onChanged={changed} />
    </div>
  );
}
