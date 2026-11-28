import type { ReactNode } from 'react';

/**
 * A stat tile: a mono uppercase label, a large tight amount, and a small delta or helper line. Used inside a <dl>
 * (the label is the <dt>, the amount the <dd>), so a screen reader hears "Received this month: 1,250.00 USD".
 * Flat: a white card with a thin border, no gradient.
 */
export function StatTile({
  label,
  value,
  unit,
  helper,
  tone = 'default',
}: {
  label: string;
  /** The formatted amount or count (formatting happens before this: money is never a number here). */
  value: ReactNode;
  unit?: string;
  /** A short sentence under the value ("3 payments", "Up 12% on last week"). */
  helper?: ReactNode;
  /** `attention` tints the value for something that needs action (overdue). */
  tone?: 'default' | 'attention';
}) {
  return (
    // Hover changes only the border colour (no lift, no shadow change); focus inside does the same.
    <div className="rounded-card border border-border bg-surface p-5 shadow-xs transition-colors duration-150 hover:border-border-strong has-[:focus-visible]:border-border-strong">
      <dt className="t-eyebrow text-text-muted">{label}</dt>
      <dd
        className={`t-amount-lg mt-3 text-[28px] leading-9 ${
          tone === 'attention' ? 'text-danger-600' : 'text-text'
        }`}
      >
        {value}
        {unit ? (
          <span className="ml-1.5 text-body font-medium tracking-normal text-text-muted">
            {unit}
          </span>
        ) : null}
      </dd>
      {helper ? <p className="mt-1.5 text-caption text-text-muted">{helper}</p> : null}
    </div>
  );
}
