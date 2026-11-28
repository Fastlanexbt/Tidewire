'use client';

import { useState } from 'react';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { useNetworkFee } from '@/components/app/use-network-fee';
import { Card, CardTitle } from '@/components/ui/card';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import type { BatchValidationView, ValidatedRowView } from '@/lib/api';
import { shortAddress } from '@/lib/format';

function RowResult({ row }: { row: ValidatedRowView }) {
  if (row.errors.length === 0) {
    return (
      <span className="text-success-600">
        <span aria-hidden="true">✓ </span>
        {row.existingRecipient ? 'Ready' : 'Ready, new recipient'}
      </span>
    );
  }
  return (
    <ul className="space-y-0.5 text-danger-600">
      {row.errors.map((e) => (
        <li key={e.code}>{e.message}</li>
      ))}
    </ul>
  );
}

/**
 * Step 2: the checked file. Every row shows what was read and either "Ready" or its problems, in words, right on the
 * row. "Show only errors" narrows the table. Rows with problems are never paid: the person fixes the file and uploads
 * it again, or sends only the rows that are ready. The summary below the table is the money that will move.
 */
export function BatchReview({
  validation,
  fileName,
  creating,
  error,
  onBack,
  onCreate,
}: {
  validation: BatchValidationView;
  fileName: string;
  creating: boolean;
  error: string | null;
  onBack: () => void;
  onCreate: (name: string) => void;
}) {
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [name, setName] = useState(fileName.replace(/\.csv$/i, '').slice(0, 120) || 'Batch');
  const networkFee = useNetworkFee('batch', Math.max(1, validation.validCount));
  const rows = onlyErrors ? validation.rows.filter((r) => r.errors.length > 0) : validation.rows;
  const hasErrors = validation.errorCount > 0;
  const total = BigInt(validation.total.units);
  const fee = BigInt(validation.fee.units);

  return (
    <div className="space-y-6">
      <Card as="section" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Check your file</CardTitle>
            <p className="text-body text-text-muted">
              {fileName}: {validation.rows.length} row{validation.rows.length === 1 ? '' : 's'}
            </p>
          </div>
          <Button full={false} variant="secondary" onClick={onBack}>
            Upload a different file
          </Button>
        </div>

        <div aria-live="polite">
          {hasErrors ? (
            <Alert tone="warning">
              <strong>
                {validation.errorCount} row{validation.errorCount === 1 ? ' has' : 's have'}{' '}
                problems.
              </strong>{' '}
              They will not be paid. Fix them in your file and upload it again, or send only the{' '}
              {validation.validCount} row{validation.validCount === 1 ? '' : 's'} that{' '}
              {validation.validCount === 1 ? 'is' : 'are'} ready.
            </Alert>
          ) : (
            <Alert tone="success">All {validation.validCount} rows are ready to pay.</Alert>
          )}
        </div>

        {hasErrors ? (
          <label className="flex w-fit cursor-pointer items-center gap-2 text-body text-text">
            <input
              type="checkbox"
              checked={onlyErrors}
              onChange={(e) => setOnlyErrors(e.target.checked)}
              className="size-4"
            />
            Show only errors
          </label>
        ) : null}

        <Table caption="Rows in the file">
          <THead>
            <tr>
              <Th>Row</Th>
              <Th>Name</Th>
              <Th>Wallet</Th>
              <Th numeric>Amount</Th>
              <Th>Reference</Th>
              <Th>Check</Th>
            </tr>
          </THead>
          <TBody>
            {rows.map((row) => (
              <Tr key={row.row}>
                <Td label="Row">{row.row}</Td>
                <Td primary>{row.name || <span className="text-text-muted">(empty)</span>}</Td>
                <Td label="Wallet">
                  <span className="whitespace-nowrap font-mono text-caption" title={row.wallet}>
                    {row.wallet.startsWith('0x') && row.wallet.length > 12
                      ? shortAddress(row.wallet)
                      : row.wallet || '(empty)'}
                  </span>
                </Td>
                <Td numeric label="Amount">
                  {row.amountDisplay ? `${row.amountDisplay} USD` : row.amount || '(empty)'}
                </Td>
                <Td label="Reference">{row.reference}</Td>
                <Td label="Check">
                  <RowResult row={row} />
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </Card>

      <Card as="section" className="space-y-4">
        <CardTitle>Summary</CardTitle>
        {validation.validCount === 0 ? (
          <p className="text-body text-text-muted">No row is ready to pay yet.</p>
        ) : (
          <>
            <dl className="grid gap-x-8 gap-y-1 text-body sm:grid-cols-2">
              <div className="flex justify-between gap-4">
                <dt className="text-text-muted">Payments</dt>
                <dd className="t-amount">{validation.validCount}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-text-muted">New recipients added</dt>
                <dd className="t-amount">{validation.newRecipients}</dd>
              </div>
            </dl>
            <FeeBreakdown
              kind="payout"
              amountUnits={total}
              feeUnits={fee}
              feeBps={validation.feeBps}
              netUnits={BigInt(validation.senderPays.units)}
              networkFeeDisplay={networkFee?.display}
              networkFeeSource={networkFee?.source}
            />
            <TextField
              label="Batch name"
              value={name}
              maxLength={120}
              hint="Only you see this. It names the batch in your list and in the report."
              onChange={(e) => setName(e.target.value)}
            />
          </>
        )}
        {error ? <Alert>{error}</Alert> : null}
        <div className="flex flex-wrap justify-end gap-3">
          <Button
            full={false}
            size="lg"
            busy={creating}
            disabled={validation.validCount === 0 || name.trim() === ''}
            onClick={() => onCreate(name.trim())}
          >
            {hasErrors
              ? `Send only the ${validation.validCount} ready row${validation.validCount === 1 ? '' : 's'}`
              : 'Continue to sign'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
