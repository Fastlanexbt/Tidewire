'use client';

import { Button, TextField } from '@/components/ui/primitives';
import type { DraftLine } from './preview';

/** The line items of the invoice editor: description, quantity and unit price per row, add and remove. */
export function InvoiceLines({
  lines,
  onChange,
  errorFor,
}: {
  lines: DraftLine[];
  onChange: (lines: DraftLine[]) => void;
  errorFor: (path: string) => string | undefined;
}) {
  const update = (index: number, patch: Partial<DraftLine>) =>
    onChange(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  return (
    <fieldset className="space-y-4">
      <legend className="text-h3 font-semibold text-text">Line items</legend>
      {lines.map((line, index) => (
        <div
          key={line.key}
          className="grid gap-3 rounded-card border border-border bg-surface-2 p-3 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:items-start"
        >
          <div className="sm:col-span-3">
            <TextField
              label={`Description (line ${index + 1})`}
              value={line.description}
              maxLength={200}
              error={errorFor(`lineItems.${index}.description`)}
              onChange={(e) => update(index, { description: e.target.value })}
            />
          </div>
          <TextField
            label="Qty"
            inputMode="decimal"
            autoComplete="off"
            value={line.quantity}
            error={errorFor(`lineItems.${index}.quantity`)}
            onChange={(e) => update(index, { quantity: e.target.value })}
            className="t-amount text-right"
          />
          <TextField
            label="Unit price (USD)"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={line.unitPrice}
            error={errorFor(`lineItems.${index}.unitPrice`)}
            onChange={(e) => update(index, { unitPrice: e.target.value })}
            className="t-amount text-right"
          />
          <div className="sm:pt-7">
            <Button
              full={false}
              variant="secondary"
              disabled={lines.length === 1}
              aria-label={`Remove line ${index + 1}`}
              onClick={() => onChange(lines.filter((_, i) => i !== index))}
            >
              Remove
            </Button>
          </div>
        </div>
      ))}
      {errorFor('lineItems') ? (
        <p role="alert" className="text-caption text-danger-600">
          {errorFor('lineItems')}
        </p>
      ) : null}
      <Button
        full={false}
        variant="secondary"
        disabled={lines.length >= 50}
        onClick={() =>
          onChange([
            ...lines,
            { key: crypto.randomUUID(), description: '', quantity: '1', unitPrice: '' },
          ])
        }
      >
        Add a line
      </Button>
    </fieldset>
  );
}
