'use client';

import { useEffect, useRef, useState } from 'react';
import { PageHeader } from '@/components/app/page-header';
import { StatusBadge } from '@/components/app/status-badge';
import type { InvoiceStatus } from '@/components/app/status-badge';
import { ButtonLink } from '@/components/ui/button-link';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/primitives';
import { RowButton, Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api-client';
import type { InvoiceDetailView, InvoiceListItemView, InvoiceSummaryView } from '@/lib/api';
import { formatDateUtc } from '@/lib/format';
import { InvoiceDrawer } from './invoice-drawer';

export interface InvoicesPage {
  data: InvoiceListItemView[];
  nextCursor: string | null;
  summary: InvoiceSummaryView;
}

const TABS = [
  { id: 'all', label: 'All', status: '' },
  { id: 'draft', label: 'Draft', status: 'DRAFT' },
  { id: 'sent', label: 'Sent', status: 'SENT,VIEWED' },
  { id: 'overdue', label: 'Overdue', status: 'OVERDUE' },
  { id: 'paid', label: 'Paid', status: 'PAID' },
  { id: 'cancelled', label: 'Cancelled', status: 'CANCELLED' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const url = (status: string, cursor?: string) =>
  `/api/v1/invoices?limit=25${status ? `&status=${status}` : ''}${
    cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
  }`;

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'danger' | 'success';
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4 shadow-xs">
      <dt className="text-caption text-text-muted">{label}</dt>
      <dd
        className={`t-amount mt-1 text-h2 font-semibold ${
          tone === 'danger'
            ? 'text-danger-600'
            : tone === 'success'
              ? 'text-success-600'
              : 'text-text'
        }`}
      >
        {value} <span className="text-caption font-medium text-text-muted">USD</span>
      </dd>
    </div>
  );
}

/**
 * /app/invoices: a summary strip (outstanding, overdue, paid in the last 30 days), status tabs and the list. A row
 * opens the invoice in a drawer where it can be sent, copied, downloaded, duplicated or cancelled.
 */
export function InvoicesView({ initial }: { initial: InvoicesPage }) {
  const [tab, setTab] = useState<TabId>('all');
  const [rows, setRows] = useState(initial.data);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [summary, setSummary] = useState(initial.summary);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const status = TABS.find((t) => t.id === tab)?.status ?? '';

  async function load(nextTab: TabId) {
    const wanted = TABS.find((t) => t.id === nextTab)?.status ?? '';
    const ticket = ++latest.current;
    setTab(nextTab);
    setLoading(true);
    setError(null);
    try {
      const page = await api.get<InvoicesPage>(url(wanted));
      if (ticket !== latest.current) return; // a newer tab was chosen meanwhile
      setRows(page.data);
      setNextCursor(page.nextCursor);
      setSummary(page.summary);
    } catch (e) {
      if (ticket === latest.current) setError(errorMessage(e));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }

  async function loadMore() {
    if (!nextCursor) return;
    setLoading(true);
    try {
      const page = await api.get<InvoicesPage>(url(status, nextCursor));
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

  /** The drawer changed an invoice (sent, cancelled, paid, duplicated): refresh the list under the current tab. */
  async function changed(detail?: InvoiceDetailView) {
    if (detail && openId !== detail.id) setOpenId(detail.id); // a duplicate opens its new draft
    await load(tab);
  }

  // A payment that is "Confirming on QIE" turns an invoice PAID within seconds: keep the list fresh meanwhile.
  const settling = openId !== null;
  useEffect(() => {
    if (!settling) return;
    const timer = setInterval(() => {
      void api
        .get<InvoicesPage>(url(status))
        .then((page) => {
          setRows((current) => {
            const fresh = new Map(page.data.map((p) => [p.id, p]));
            return current.map((r) => fresh.get(r.id) ?? r);
          });
          setSummary(page.summary);
        })
        .catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [settling, status]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices"
        description="Bill clients anywhere and get paid in digital dollars."
        action={<ButtonLink href="/app/invoices/new">New invoice</ButtonLink>}
      />

      <dl className="grid gap-3 sm:grid-cols-3" aria-label="Invoice summary">
        <Stat label="Outstanding" value={summary.outstanding.display} />
        <Stat label="Overdue" value={summary.overdue.display} tone="danger" />
        <Stat
          label="Paid in the last 30 days"
          value={summary.paidLast30Days.display}
          tone="success"
        />
      </dl>

      <div role="group" aria-label="Filter invoices by status" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => void load(t.id)}
            className={`h-9 rounded-full border px-4 text-body font-medium transition-colors ${
              tab === t.id
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-border-strong bg-surface text-text hover:bg-surface-2'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div aria-live="polite" aria-busy={loading}>
        {error ? <ErrorState description={error} /> : null}
        {!error && rows.length === 0 && !loading ? (
          tab === 'all' ? (
            <EmptyState
              title="No invoices yet"
              description="Create an invoice, send it, and your customer pays from their own wallet. It shows here with its status."
              action={<ButtonLink href="/app/invoices/new">New invoice</ButtonLink>}
            />
          ) : (
            <EmptyState
              title={`No ${TABS.find((t) => t.id === tab)?.label.toLowerCase()} invoices`}
              description="Nothing matches this filter right now."
            />
          )
        ) : null}
        {rows.length > 0 ? (
          <Table caption="Invoices">
            <THead>
              <tr>
                <Th>Invoice</Th>
                <Th>Customer</Th>
                <Th>Due</Th>
                <Th>Status</Th>
                <Th numeric>Amount</Th>
              </tr>
            </THead>
            <TBody>
              {rows.map((invoice) => (
                <Tr key={invoice.id}>
                  <Td>
                    <RowButton onClick={() => setOpenId(invoice.id)}>{invoice.number}</RowButton>
                  </Td>
                  <Td>{invoice.customer.name}</Td>
                  <Td>
                    <span className="whitespace-nowrap text-text-muted">
                      {formatDateUtc(invoice.dueDate)}
                    </span>
                  </Td>
                  <Td>
                    <StatusBadge kind="invoice" status={invoice.status as InvoiceStatus} />
                  </Td>
                  <Td numeric>{invoice.total.display} USD</Td>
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

      <InvoiceDrawer invoiceId={openId} onClose={() => setOpenId(null)} onChanged={changed} />
    </div>
  );
}
