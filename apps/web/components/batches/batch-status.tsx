'use client';

import { useEffect, useState } from 'react';
import { ConfirmStatus } from '@/components/app/confirm-status';
import { StatusBadge } from '@/components/app/status-badge';
import type { PaymentStatus } from '@/components/app/status-badge';
import { TxLink } from '@/components/app/tx-link';
import { Card, CardTitle } from '@/components/ui/card';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Alert, Button } from '@/components/ui/primitives';
import { api } from '@/lib/api-client';
import type { BatchDetailView } from '@/lib/api';
import { describeConfirmation } from '@/lib/confirm/describe';
import { useTxConfirmation } from '@/lib/confirm/use-confirmation';
import type { ConfirmResponse } from '@/lib/confirm/use-confirmation';
import { failureText, shortAddress } from '@/lib/format';

interface BatchConfirmResponse extends ConfirmResponse {
  batch: BatchDetailView;
}

const POLL_MS = 3000;
const DONE = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

/**
 * Step 4: every line with its live status. While anything is still "Confirming on QIE" the table refreshes every 3
 * seconds; each line turns Completed when the indexer sees its own `PayoutSettled` event, and the batch when it sees
 * `BatchSettled`. This screen never decides that a payment completed: it only shows what the server says.
 */
export function BatchStatus({ initial, onNew }: { initial: BatchDetailView; onNew: () => void }) {
  const [batch, setBatch] = useState(initial);
  const over = DONE.has(batch.status) && batch.counts.open === 0;
  const settling = batch.status === 'SETTLING';

  // While the one transaction is confirming, ask the server where it is (it reads the chain itself and applies the chain's
  // own events once they are 3 blocks deep); the plain refresh below is for every other open state.
  const { progress, elapsedMs } = useTxConfirmation<BatchConfirmResponse>({
    url: `/api/v1/batches/${initial.id}/confirm`,
    active: settling,
    onResult: (response) => setBatch(response.batch),
  });
  const view = describeConfirmation({ status: batch.status, progress, elapsedMs });

  useEffect(() => {
    if (over || settling) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const next = await api.get<BatchDetailView>(`/api/v1/batches/${initial.id}`);
        if (!cancelled) setBatch(next);
      } catch {
        // A missed poll is harmless; the next one tries again.
      }
    };
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [initial.id, over, settling]);

  const total = batch.lines.length;
  return (
    <Card as="section" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>{batch.name}</CardTitle>
          <p className="text-body text-text-muted">
            {batch.total.display} USD to {total} recipient{total === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/v1/batches/${batch.id}/report.csv`}
            className="inline-flex h-10 items-center justify-center rounded-button border border-border-strong bg-surface px-4 text-body font-semibold text-text transition-colors hover:bg-surface-2"
          >
            Download report (CSV)
          </a>
          <Button full={false} variant="secondary" onClick={onNew}>
            Start another batch
          </Button>
        </div>
      </div>

      <div aria-live="polite" className="space-y-3">
        {batch.status === 'COMPLETED' ? (
          <Alert tone="success">
            <strong>Batch completed.</strong> All {total} payments reached their recipients.
          </Alert>
        ) : batch.status === 'FAILED' || batch.status === 'CANCELLED' ? (
          <Alert tone={batch.status === 'FAILED' ? 'danger' : 'info'}>
            {batch.status === 'FAILED'
              ? 'This batch did not complete. Nothing was paid unless a line below says Completed.'
              : 'This batch was cancelled. Nothing was sent.'}
          </Alert>
        ) : settling ? (
          <>
            <Alert tone="info">
              {batch.counts.completed} of {total} completed.
            </Alert>
            <ConfirmStatus view={view} txHash={null} />
          </>
        ) : (
          <Alert tone="info">
            {batch.counts.completed} of {total} completed.
          </Alert>
        )}
        {batch.txHash ? (
          <p className="text-body">
            <TxLink hash={batch.txHash} />
          </p>
        ) : null}
      </div>

      <Table caption="Payments in this batch">
        <THead>
          <tr>
            <Th>#</Th>
            <Th>Name</Th>
            <Th>Wallet</Th>
            <Th numeric>Amount</Th>
            <Th>Status</Th>
          </tr>
        </THead>
        <TBody>
          {batch.lines.map((line) => {
            const why = failureText(line.failureCode, null);
            return (
              <Tr key={line.id}>
                <Td label="No.">{line.position}</Td>
                <Td primary>
                  {line.name}
                  {line.reference ? (
                    <span className="block text-caption text-text-muted">{line.reference}</span>
                  ) : null}
                </Td>
                <Td label="Wallet">
                  <span className="font-mono text-caption" title={line.wallet}>
                    {shortAddress(line.wallet)}
                  </span>
                </Td>
                <Td numeric label="Amount">
                  {line.amount.display} USD
                </Td>
                <Td label="Status">
                  <StatusBadge status={line.status as PaymentStatus} />
                  {why ? <span className="block text-caption text-text-muted">{why}</span> : null}
                </Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
    </Card>
  );
}
