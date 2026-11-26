import Link from 'next/link';
import { StatusBadge } from '@/components/app/status-badge';
import type { PaymentStatus } from '@/components/app/status-badge';
import { ButtonLink } from '@/components/ui/button-link';
import { Card, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import type { DashboardView } from '@/lib/api/dashboard';
import { formatDateTimeUtc, formatDateUtc, shortAddress } from '@/lib/format';
import { SetupChecklist } from './setup-checklist';
import { VolumeChart } from './volume-chart';

const RANGES = [
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
] as const;

function Stat({
  label,
  value,
  unit,
  note,
}: {
  label: string;
  value: string;
  unit?: string;
  note?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4 shadow-xs">
      <dt className="text-caption text-text-muted">{label}</dt>
      <dd className="t-amount mt-1 text-h2 font-semibold text-text">
        {value}
        {unit ? (
          <span className="ml-1 text-caption font-medium text-text-muted">{unit}</span>
        ) : null}
      </dd>
      {note ? <p className="mt-1 text-caption text-text-muted">{note}</p> : null}
    </div>
  );
}

function Balances({ view }: { view: DashboardView }) {
  const { wallets, totalQusdc } = view.balances;
  return (
    <Card as="section" className="lg:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle id="balances">Wallet balances</CardTitle>
        <ButtonLink href="/onboarding" variant="secondary" size="sm">
          {wallets.length === 0 ? 'Connect a wallet' : 'Manage wallets'}
        </ButtonLink>
      </div>
      {wallets.length === 0 ? (
        <p className="mt-3 text-body text-text-muted">
          No wallet connected yet. Connect QIE Wallet or MetaMask to receive and send payments.
        </p>
      ) : (
        <>
          <p className="t-amount mt-2 text-h1 font-semibold text-text">
            {totalQusdc ? totalQusdc.display : 'Unavailable'}{' '}
            <span className="text-body font-medium text-text-muted">USD in your wallets</span>
          </p>
          <ul aria-labelledby="balances" className="mt-3 divide-y divide-border">
            {wallets.map((w) => (
              <li
                key={w.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-body"
              >
                <span>
                  <span className="font-medium text-text">{w.label}</span>{' '}
                  <span className="font-mono text-caption text-text-muted" title={w.address}>
                    {shortAddress(w.address)}
                  </span>
                  {w.isReceiving ? (
                    <span className="ml-2 text-caption text-text-muted">Receives payments</span>
                  ) : null}
                </span>
                <span className="t-amount text-right">
                  {w.verified ? (
                    <>
                      {w.qusdc ? `${w.qusdc.display} USD` : 'Balance unavailable'}
                      <span className="ml-3 text-caption text-text-muted">
                        {w.qie !== null ? `${w.qie} QIE for network fees` : ''}
                      </span>
                    </>
                  ) : (
                    <span className="text-caption text-text-muted">Not verified</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function QuickActions() {
  const actions = [
    { href: '/app/payments/new', label: 'Send payment' },
    { href: '/app/invoices/new', label: 'Create invoice' },
    { href: '/app/links', label: 'Payment link' },
    { href: '/app/recipients', label: 'Add recipient' },
    { href: '/app/batches', label: 'Batch payout' },
  ];
  return (
    <Card as="section">
      <CardTitle id="quick">Quick actions</CardTitle>
      <ul aria-labelledby="quick" className="mt-3 grid gap-2">
        {actions.map((a) => (
          <li key={a.href}>
            <ButtonLink href={a.href} variant="secondary" className="w-full">
              {a.label}
            </ButtonLink>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * /app (DESIGN_SYSTEM §5 "Overview"): wallet balances read from the chain and quick actions; then, for an organization
 * that has done something, the numbers for the chosen range, the volume chart, outstanding invoices and recent
 * activity. A brand-new organization sees a setup checklist instead of rows of zeros.
 */
export function DashboardPage({
  view,
  organizationName,
}: {
  view: DashboardView;
  organizationName: string;
}) {
  return (
    <div className="space-y-6">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-h1 font-semibold text-text">Overview</h1>
          <p className="mt-1 text-body text-text-muted">{organizationName}</p>
        </div>
        {!view.isNew ? (
          <nav aria-label="Time range" className="flex gap-2">
            {RANGES.map((r) => (
              <Link
                key={r.id}
                href={`/app?range=${r.id}`}
                aria-current={view.range === r.id ? 'true' : undefined}
                className={`inline-flex h-9 items-center rounded-full border px-4 text-body font-medium ${
                  view.range === r.id
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-border-strong bg-surface text-text hover:bg-surface-2'
                }`}
              >
                {r.label}
              </Link>
            ))}
          </nav>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Balances view={view} />
        <QuickActions />
      </div>

      {view.isNew ? (
        <SetupChecklist checklist={view.checklist} />
      ) : (
        <>
          <section aria-label="Totals for the range" className="space-y-3">
            <dl className="grid gap-3 sm:grid-cols-3">
              <Stat label="Collected" value={view.collected.display} unit="USD" />
              <Stat label="Paid out" value={view.paidOut.display} unit="USD" />
              <Stat label="Fees" value={view.fees.display} unit="USD" />
            </dl>
            <dl className="grid gap-3 sm:grid-cols-3">
              <Stat label="Pending" value={String(view.counts.pending)} />
              <Stat label="Completed" value={String(view.counts.completed)} />
              <Stat label="Failed" value={String(view.counts.failed)} />
            </dl>
            <p className="text-caption text-text-muted">
              Completed payments from {formatDateUtc(view.from)} to {formatDateUtc(view.to)} (UTC).
              Counts are payments created in that time.
            </p>
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card as="section" className="lg:col-span-2">
              <CardTitle id="volume">Volume</CardTitle>
              <div className="mt-3">
                <VolumeChart series={view.series} />
              </div>
            </Card>
            <Card as="section">
              <CardTitle id="outstanding">Outstanding invoices</CardTitle>
              <p className="t-amount mt-1 text-h2 font-semibold text-text">
                {view.outstanding.total.display}{' '}
                <span className="text-caption font-medium text-text-muted">USD</span>
              </p>
              {view.outstanding.invoices.length === 0 ? (
                <p className="mt-3 text-body text-text-muted">Nothing is waiting to be paid.</p>
              ) : (
                <ul aria-labelledby="outstanding" className="mt-3 divide-y divide-border">
                  {view.outstanding.invoices.map((i) => (
                    <li key={i.id} className="py-2 text-body">
                      <div className="flex justify-between gap-3">
                        <span className="font-medium text-text">{i.number}</span>
                        <span className="t-amount">{i.outstanding.display} USD</span>
                      </div>
                      <div className="flex justify-between gap-3 text-caption text-text-muted">
                        <span>{i.customerName}</span>
                        <span className={i.overdue ? 'font-medium text-danger-600' : ''}>
                          {i.overdue ? 'Overdue · ' : 'Due '}
                          {formatDateUtc(i.dueDate)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <Link
                href="/app/invoices"
                className="mt-3 inline-block text-body font-medium text-brand-600 underline underline-offset-4"
              >
                All invoices{view.outstanding.count > 5 ? ` (${view.outstanding.count} open)` : ''}
              </Link>
            </Card>
          </div>

          <Card as="section" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle id="recent">Recent activity</CardTitle>
              <ButtonLink href="/app/payments" variant="secondary" size="sm">
                See all payments
              </ButtonLink>
            </div>
            {view.recent.length === 0 ? (
              <EmptyState
                title="No payments yet"
                description="Payments you send and receive will show here."
              />
            ) : (
              <Table caption="Recent payments">
                <THead>
                  <tr>
                    <Th>Date</Th>
                    <Th>Counterparty</Th>
                    <Th>Status</Th>
                    <Th numeric>Amount</Th>
                  </tr>
                </THead>
                <TBody>
                  {view.recent.map((p) => (
                    <Tr key={p.id}>
                      <Td>
                        <span className="whitespace-nowrap text-text-muted">
                          {formatDateTimeUtc(p.createdAt)}
                        </span>
                      </Td>
                      <Td>
                        <Link
                          href="/app/payments"
                          className="font-medium text-text hover:underline"
                        >
                          {p.counterparty ??
                            (p.direction === 'IN' ? 'Incoming payment' : 'Payment')}
                        </Link>
                      </Td>
                      <Td>
                        <StatusBadge status={p.status as PaymentStatus} />
                      </Td>
                      <Td numeric>
                        <span
                          className={
                            p.direction === 'IN'
                              ? 'whitespace-nowrap text-success-600'
                              : 'whitespace-nowrap'
                          }
                        >
                          {p.direction === 'IN' ? '+' : '−'}
                          {p.amount.display} USD
                        </span>
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
