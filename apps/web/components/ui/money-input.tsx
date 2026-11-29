'use client';

import { AmountParseError, parseAmount } from '@tidewire/core/money';
import { useState } from 'react';
import { Field } from './primitives';

/**
 * MoneyInput (DESIGN_SYSTEM §3): a text field (never type=number) with right-aligned mono digits and a "USD"
 * suffix. The text is validated with `parseAmount` when the person leaves the field, so "1,250.50" is fine and
 * "1e3", "-5" or seven decimals are refused with a plain sentence. The parsed value is `bigint` base units.
 */
export function MoneyInput({
  label,
  value,
  onChange,
  hint,
  error,
  allowZero = false,
  disabled,
  required,
  decimals,
  unit = 'USD',
}: {
  label: string;
  value: string;
  /** Called on every keystroke with the text and, if it is a valid amount, the parsed base units (else null). */
  onChange: (text: string, units: bigint | null) => void;
  hint?: string;
  /** An error from the form (for example "More than your balance"); it wins over the format error. */
  error?: string | null;
  allowZero?: boolean;
  disabled?: boolean;
  required?: boolean;
  /** Decimal places of the asset (default: QUSDC's 6). QIE has 18. */
  decimals?: number;
  /** The suffix shown inside the field (default "USD"); the swap page shows the asset's symbol. */
  unit?: string;
}) {
  const [formatError, setFormatError] = useState<string | null>(null);

  function check(text: string): bigint | null {
    try {
      const units = parseAmount(text, decimals);
      if (units === 0n && !allowZero) {
        setFormatError('Enter an amount greater than zero');
        return null;
      }
      setFormatError(null);
      return units;
    } catch (e) {
      if (e instanceof AmountParseError) setFormatError(e.message);
      else throw e;
      return null;
    }
  }

  function tryParse(text: string): bigint | null {
    try {
      const units = parseAmount(text, decimals);
      return units === 0n && !allowZero ? null : units;
    } catch {
      return null;
    }
  }

  return (
    <Field label={label} hint={hint} error={error ?? formatError}>
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <input
            id={id}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            placeholder="0.00"
            value={value}
            disabled={disabled}
            required={required}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            onChange={(e) => {
              if (formatError) setFormatError(null);
              onChange(e.target.value, tryParse(e.target.value));
            }}
            onBlur={() => {
              if (value.trim() !== '') check(value);
              else if (required) setFormatError('Enter an amount');
            }}
            className="t-amount block h-11 w-full rounded-input lg:h-10 border border-border-strong bg-surface pr-14 pl-3 text-right text-text placeholder:text-text-subtle disabled:bg-surface-2 disabled:text-text-subtle aria-[invalid=true]:border-danger-600"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-caption font-medium text-text-muted"
          >
            {unit}
          </span>
        </div>
      )}
    </Field>
  );
}
