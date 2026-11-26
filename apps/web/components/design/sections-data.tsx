'use client';

import { formatAmount, mulBps } from '@tidewire/core/money';
import { useState } from 'react';
import { AmountDisplay } from '@/components/app/amount-display';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { PaymentTimeline, stepsForStatus } from '@/components/app/payment-timeline';
import { StatusBadge } from '@/components/app/status-badge';
import type { PaymentStatus } from '@/components/app/status-badge';
import { TxLink } from '@/components/app/tx-link';
import { Button } from '@/components/ui/primitives';
import { Drawer } from '@/components/ui/modal';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { Skeleton, TableSkeleton } from '@/components/ui/skeleton';
import { RowButton, Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { WalletConnectView } from '@/components/wallet/wallet-connect-view';
import type { ConnectViewState } from '@/components/wallet/wallet-connect-view';
import { Section } from './sections-basic';

/** Showcase sections for the app components. Everything shown here is SAMPLE data for design only. */

const SAMPLE_HASH = `0x${'ab12'.repeat(16)}`;

export function AmountsSection() {
  return (
    <Section id="amounts" title="Amounts">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1">
          <p className="t-caption text-text-muted">amount-xl</p>
          <AmountDisplay units={12_480_250_000n} size="xl" />
        </div>
        <div className="space-y-1">
          <p className="t-caption text-text-muted">amount-lg</p>
          <AmountDisplay units={1_250_500_000n} size="lg" />
        </div>
        <div className="space-y-1">
          <p className="t-caption text-text-muted">amount (incoming, outgoing)</p>
          <div className="flex flex-col gap-1">
            <AmountDisplay units={1_250_500_000n} direction="IN" />
            <AmountDisplay units={75_000_000n} direction="OUT" />
          </div>
        </div>
      </div>
    </Section>
  );
}

export function FeesSection() {
  const amount = 1_000_000_000n;
  const fee = mulBps(amount, 50);
  return (
    <Section id="fees" title="Fee breakdown">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-caption text-text-muted">
            Collection (invoice or link): the fee comes out of what you receive
          </p>
          <FeeBreakdown
            kind="collection"
            amountUnits={amount}
            feeUnits={fee}
            feeBps={50}
            netUnits={amount - fee}
          />
        </div>
        <div className="space-y-2">
          <p className="text-caption text-text-muted">Payout, with an estimated network fee</p>
          <FeeBreakdown
            kind="payout"
            amountUnits={amount}
            feeUnits={fee}
            feeBps={50}
            netUnits={amount + fee}
            networkFeeDisplay="about 0.01 USD"
          />
        </div>
      </div>
    </Section>
  );
}

const TIMELINES: PaymentStatus[] = ['SETTLING', 'COMPLETED', 'FAILED'];

export function TimelineSection() {
  return (
    <Section id="timeline" title="Payment timeline and Transaction ID">
      <div className="grid gap-6 sm:grid-cols-3">
        {TIMELINES.map((status) => (
          <div key={status} className="space-y-3">
            <StatusBadge status={status} />
            <PaymentTimeline
              steps={stepsForStatus(status, {
                created: '2026-11-25T09:00:00Z',
                submitted: '2026-11-25T09:02:00Z',
                ...(status === 'COMPLETED'
                  ? { confirmed: '2026-11-25T09:02:30Z', completed: '2026-11-25T09:02:31Z' }
                  : {}),
              })}
            />
          </div>
        ))}
      </div>
      <TxLink hash={SAMPLE_HASH} />
    </Section>
  );
}

const ROWS: { id: string; name: string; units: bigint; status: PaymentStatus }[] = [
  { id: '1', name: 'Sample recipient A', units: 250_000_000n, status: 'COMPLETED' },
  { id: '2', name: 'Sample recipient B', units: 1_250_500_000n, status: 'SETTLING' },
  { id: '3', name: 'Sample recipient C', units: 75_000_000n, status: 'FAILED' },
];

export function TableSection() {
  const [openId, setOpenId] = useState<string | null>(null);
  const row = ROWS.find((r) => r.id === openId);
  return (
    <Section id="table" title="Table and detail drawer">
      <Table caption="Sample payments">
        <THead>
          <tr>
            <Th>Recipient</Th>
            <Th>Status</Th>
            <Th numeric>Amount</Th>
          </tr>
        </THead>
        <TBody>
          {ROWS.map((r) => (
            <Tr key={r.id}>
              <Td>
                <RowButton onClick={() => setOpenId(r.id)}>{r.name}</RowButton>
              </Td>
              <Td>
                <StatusBadge status={r.status} />
              </Td>
              <Td numeric>{formatAmount(r.units)} USD</Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      <Drawer
        open={row !== undefined}
        onClose={() => setOpenId(null)}
        title={row?.name ?? 'Payment'}
        description="Sample data, for the design showcase only."
      >
        {row ? (
          <div className="space-y-5">
            <StatusBadge status={row.status} />
            <PaymentTimeline
              steps={stepsForStatus(row.status, { created: '2026-11-25T09:00:00Z' })}
            />
            <TxLink hash={SAMPLE_HASH} />
          </div>
        ) : null}
      </Drawer>
    </Section>
  );
}

export function LoadingSection() {
  return (
    <Section id="loading" title="Skeletons">
      <div className="space-y-3">
        <Skeleton className="h-6 w-48" />
        <TableSkeleton rows={3} columns={3} />
      </div>
    </Section>
  );
}

export function EmptyErrorSection() {
  return (
    <Section id="empty" title="Empty and error states">
      <div className="grid gap-4 sm:grid-cols-2">
        <EmptyState
          title="No payments yet"
          description="Payments you send and receive will be listed here."
          action={<Button full={false}>Send payment</Button>}
        />
        <ErrorState
          requestId="req_sample_123"
          action={
            <Button full={false} variant="secondary">
              Try again
            </Button>
          }
        />
      </div>
    </Section>
  );
}

const WALLETS = [
  { id: 'me.qiewallet', name: 'QIE Wallet' },
  { id: 'io.metamask', name: 'MetaMask' },
];
const WALLET_STATES: { title: string; state: ConnectViewState }[] = [
  { title: 'No wallet installed', state: { kind: 'no-wallet' } },
  { title: 'Ready (QIE Wallet first)', state: { kind: 'idle', wallets: WALLETS } },
  { title: 'Connecting', state: { kind: 'connecting', walletName: 'QIE Wallet' } },
  {
    title: 'Wrong network',
    state: {
      kind: 'wrong-network',
      address: '0x1234567890abcdef1234567890abcdef12345678',
      expectedChainId: 1990,
    },
  },
  {
    title: 'Switching network',
    state: { kind: 'switching', address: '0x1234567890abcdef1234567890abcdef12345678' },
  },
  { title: 'Waiting for your signature', state: { kind: 'signing' } },
  {
    title: 'Connected',
    state: { kind: 'connected', address: '0x1234567890abcdef1234567890abcdef12345678' },
  },
  {
    title: 'You cancelled',
    state: {
      kind: 'error',
      message: 'You cancelled the request in your wallet. Nothing was sent.',
      wallets: WALLETS,
    },
  },
];

export function WalletStatesSection() {
  return (
    <Section id="wallet" title="Wallet connect button, every state">
      <div className="grid gap-5 sm:grid-cols-2">
        {WALLET_STATES.map(({ title, state }) => (
          <div key={title} className="space-y-2 rounded-lg border border-border bg-surface p-4">
            <p className="t-caption text-text-muted">{title}</p>
            <WalletConnectView
              state={state}
              fallbackWallets={WALLETS}
              label={(name) => `Continue with ${name}`}
              onPick={() => undefined}
              onDisconnect={() => undefined}
            />
          </div>
        ))}
      </div>
    </Section>
  );
}
