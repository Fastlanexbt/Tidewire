import type { ButtonHTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';

/**
 * Table (DESIGN_SYSTEM §3): sticky header, row hover, right-aligned numeric columns. Rows are opened with a real
 * button inside the first cell (`RowButton`), so keyboard users tab to the row and press Enter; the row itself is
 * never a click target without a keyboard equivalent.
 */

export function Table({
  caption,
  children,
  maxHeight,
}: {
  /** Describes the table for screen readers; visually hidden. */
  caption: string;
  children: ReactNode;
  /** A CSS max-height (for example "28rem") turns on the scroll area the sticky header sticks within. */
  maxHeight?: string;
}) {
  return (
    <div
      className="relative overflow-auto rounded-card border border-border bg-surface"
      style={maxHeight ? { maxHeight } : undefined}
      // A scrolling region must be reachable by keyboard (axe: scrollable-region-focusable).
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      role="region"
      aria-label={caption}
    >
      <table className="tw-stack w-full border-collapse text-left text-body">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return <thead>{children}</thead>;
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-border">{children}</tbody>;
}

export function Tr({ children }: { children: ReactNode }) {
  // A light tint on hover, and the same tint while a link or button inside the row has keyboard focus.
  return (
    <tr className="transition-colors duration-150 hover:bg-surface-2/60 has-[:focus-visible]:bg-surface-2/60">
      {children}
    </tr>
  );
}

export function Th({
  numeric = false,
  className = '',
  ...props
}: { numeric?: boolean } & ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      {...props}
      className={`t-caption sticky top-0 border-b border-border bg-surface-2 px-4 py-2.5 text-text-muted ${
        numeric ? 'text-right' : 'text-left'
      } ${className}`}
    />
  );
}

export function Td({
  numeric = false,
  label,
  primary = false,
  className = '',
  ...props
}: {
  numeric?: boolean;
  /** The cell that names the row (shown as the card title on a phone). */
  primary?: boolean;
  /** The column name, shown beside the value when the row becomes a stacked card on a phone. */
  label?: string;
} & TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      data-label={primary ? undefined : label}
      data-primary={primary ? '' : undefined}
      {...props}
      className={`px-4 py-3 align-middle ${numeric ? 't-amount text-right' : ''} ${className}`}
    />
  );
}

/** The focusable control inside a row's first cell that opens the row's detail drawer. */
export function RowButton({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`rounded-sm text-left font-medium text-text underline-offset-4 hover:underline ${className}`}
    />
  );
}
