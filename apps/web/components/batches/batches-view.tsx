'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/app/page-header';
import { Badge } from '@/components/ui/badge';
import type { BadgeTone } from '@/components/ui/badge';
import { Card, CardTitle } from '@/components/ui/card';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Alert, Button, Spinner } from '@/components/ui/primitives';
import { WalletBalances } from '@/components/wallet/wallet-balances';
import { WalletLinkCta } from '@/components/wallet/wallet-link';
import { api, errorMessage } from '@/lib/api-client';
import type { BatchDetailView, BatchTxView, BatchValidationView, BatchView } from '@/lib/api';
import { formatDateTimeUtc } from '@/lib/format';
import { BatchReview } from './batch-review';
import { BatchSign } from './batch-sign';
import { BatchStatus } from './batch-status';
import { BatchUpload } from './batch-upload';

type Phase =
  | { kind: 'upload' }
  | { kind: 'review'; validation: BatchValidationView; fileName: string }
  | { kind: 'sign'; batch: BatchView; tx: BatchTxView }
  | { kind: 'status'; detail: BatchDetailView };

const LOOK: Record<string, { tone: BadgeTone; label: string }> = {
  AWAITING_FUNDING: { tone: 'warning', label: 'Not sent yet' },
  SETTLING: { tone: 'info', label: 'Confirming on QIE' },
  COMPLETED: { tone: 'success', label: 'Completed' },
  FAILED: { tone: 'danger', label: 'Failed' },
  CANCELLED: { tone: 'neutral', label: 'Cancelled' },
};

/**
 * /app/batches (HACKATHON_SCOPE §2, row 11): ONE flow on one page. Template → upload → check (rows, errors, summary) →
 * sign once → live status per line → report. The batches already made are listed underneath: a batch that was never
 * signed can be continued, any other opens its live status.
 */
export function BatchesView({
  recent: initialRecent,
  linkedWallets,
  payoutFeeBps,
}: {
  recent: BatchView[];
  linkedWallets: string[];
  payoutFeeBps: number;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: 'upload' });
  const [recent, setRecent] = useState(initialRecent);
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remember = (batch: BatchView) =>
    setRecent((current) => [batch, ...current.filter((b) => b.id !== batch.id)].slice(0, 10));

  async function create(validation: BatchValidationView, name: string, fileName: string) {
    setCreating(true);
    setError(null);
    try {
      const created = await api.post<{ batch: BatchView; tx: BatchTxView }>(
        '/api/v1/batches',
        {
          name,
          fileName,
          // Only the rows that are ready: the server checks every one of them again.
          rows: validation.rows
            .filter((r) => r.errors.length === 0)
            .map((r) => ({
              name: r.name,
              email: r.email,
              wallet: r.wallet,
              amount: r.amount,
              reference: r.reference,
            })),
        },
        { idempotent: true },
      );
      remember(created.batch);
      setPhase({ kind: 'sign', batch: created.batch, tx: created.tx });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  async function cancel(batch: BatchView) {
    setCancelling(true);
    setError(null);
    try {
      const done = await api.post<BatchDetailView>(`/api/v1/batches/${batch.id}/cancel`, {});
      remember(done);
      setPhase({ kind: 'upload' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCancelling(false);
    }
  }

  async function open(batch: BatchView) {
    setOpening(batch.id);
    setError(null);
    try {
      if (batch.status === 'AWAITING_FUNDING') {
        const tx = await api.get<BatchTxView>(`/api/v1/batches/${batch.id}/tx-params`);
        setPhase({ kind: 'sign', batch, tx });
      } else {
        setPhase({
          kind: 'status',
          detail: await api.get<BatchDetailView>(`/api/v1/batches/${batch.id}`),
        });
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setOpening(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payouts"
        title="Batch payouts"
        description="Pay many people in one transaction from a CSV file."
      />

      {/* The same QIE and QUSDC balances every screen shows (one shared hook). */}
      <WalletBalances variant="list" />

      {linkedWallets.length === 0 ? (
        <Alert tone="warning">
          <p>
            Link a wallet to your organization before sending a batch: the money is paid from it.
          </p>
          <div className="mt-2">
            <WalletLinkCta linked={linkedWallets} />
          </div>
        </Alert>
      ) : null}

      {phase.kind === 'upload' ? (
        <BatchUpload
          onValidated={(validation, fileName) => setPhase({ kind: 'review', validation, fileName })}
        />
      ) : null}
      {phase.kind === 'review' ? (
        <BatchReview
          validation={phase.validation}
          fileName={phase.fileName}
          creating={creating}
          error={error}
          onBack={() => {
            setError(null);
            setPhase({ kind: 'upload' });
          }}
          onCreate={(name) => void create(phase.validation, name, phase.fileName)}
        />
      ) : null}
      {phase.kind === 'sign' ? (
        <BatchSign
          key={phase.batch.id}
          batch={phase.batch}
          tx={phase.tx}
          linkedWallets={linkedWallets}
          payoutFeeBps={payoutFeeBps}
          cancelling={cancelling}
          onCancel={() => void cancel(phase.batch)}
          onSent={(detail) => {
            remember(detail);
            setPhase({ kind: 'status', detail });
          }}
        />
      ) : null}
      {phase.kind === 'status' ? (
        <BatchStatus
          key={phase.detail.id}
          initial={phase.detail}
          onNew={() => setPhase({ kind: 'upload' })}
        />
      ) : null}
      {phase.kind !== 'review' && error ? <Alert>{error}</Alert> : null}

      {recent.length > 0 ? (
        <Card as="section" className="space-y-3">
          <CardTitle>Your batches</CardTitle>
          <Table caption="Recent batches">
            <THead>
              <tr>
                <Th>Batch</Th>
                <Th>Created</Th>
                <Th>Status</Th>
                <Th numeric>Payments</Th>
                <Th numeric>Total</Th>
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </THead>
            <TBody>
              {recent.map((b) => {
                const look = LOOK[b.status] ?? { tone: 'neutral' as const, label: b.status };
                return (
                  <Tr key={b.id}>
                    <Td primary>{b.name}</Td>
                    <Td label="Created">
                      <span className="whitespace-nowrap text-text-muted">
                        {formatDateTimeUtc(b.createdAt)}
                      </span>
                    </Td>
                    <Td label="Status">
                      <Badge tone={look.tone}>{look.label}</Badge>
                    </Td>
                    <Td numeric label="Payments">
                      {b.rowCount}
                    </Td>
                    <Td numeric label="Total">
                      <span className="whitespace-nowrap">{b.total.display} USD</span>
                    </Td>
                    <Td>
                      <span className="flex justify-end gap-2">
                        {b.status !== 'CANCELLED' ? (
                          <Button
                            full={false}
                            variant="secondary"
                            disabled={opening !== null}
                            onClick={() => void open(b)}
                          >
                            {opening === b.id ? <Spinner /> : null}
                            {b.status === 'AWAITING_FUNDING' ? 'Continue' : 'Open'}
                            <span className="sr-only"> {b.name}</span>
                          </Button>
                        ) : null}
                        <a
                          href={`/api/v1/batches/${b.id}/report.csv`}
                          className="inline-flex h-10 items-center justify-center rounded-button border border-border-strong bg-surface px-4 text-body font-semibold text-text transition-colors hover:bg-surface-2"
                        >
                          Report<span className="sr-only"> for {b.name} (CSV)</span>
                        </a>
                      </span>
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}
