import type { ReactNode } from 'react';

/**
 * The panel shown before anything is signed: who gets paid, in which token, how much, the fee and the network, and a
 * "checks" list. Each check is computed by the CALLER from real values (for example: the amount equals the server's
 * quote, the token is the expected QUSDC address, the wallet is on the right chain), never made up here. Flat, same
 * checklist idea as the landing page's "Checked before you sign".
 */

export interface ConfirmationRow {
  label: string;
  value: ReactNode;
  /** The row to emphasise (what the person pays). */
  strong?: boolean;
}

export interface ConfirmationCheck {
  label: string;
  ok: boolean;
  /** Shown under a failed check, in plain words. */
  detail?: string;
}

export function ConfirmationPanel({
  title = 'Check before you sign',
  rows,
  checks,
}: {
  title?: string;
  rows: ConfirmationRow[];
  checks: ConfirmationCheck[];
}) {
  const passed = checks.filter((c) => c.ok).length;
  return (
    <section
      aria-label={title}
      data-testid="confirmation-panel"
      className="overflow-hidden rounded-card border border-border bg-surface"
    >
      <h2 className="t-eyebrow border-b border-border px-5 py-3 text-text-muted">{title}</h2>
      <dl className="divide-y divide-border px-5">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 py-3">
            <dt className="text-body text-text-muted">{row.label}</dt>
            <dd
              className={`text-right text-body ${row.strong ? 't-amount font-semibold text-text' : 'text-text'}`}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {checks.length > 0 ? (
        <div className="border-t border-border bg-surface-2/50 px-5 py-4">
          <p className="t-eyebrow text-text-muted" aria-live="polite">
            {passed} of {checks.length} checks passed
          </p>
          <ul className="mt-3 space-y-2">
            {checks.map((check) => (
              <li key={check.label} className="flex items-start gap-2.5 text-body text-text">
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ${
                    check.ok
                      ? 'bg-success-600 text-text-inverse'
                      : 'bg-danger-600 text-text-inverse'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="size-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d={check.ok ? 'M5 12.5l4.5 4.5L19 7.5' : 'M6 6l12 12M18 6L6 18'} />
                  </svg>
                </span>
                <span>
                  {check.label}
                  <span className="sr-only">{check.ok ? ': passed' : ': failed'}</span>
                  {!check.ok && check.detail ? (
                    <span className="block text-caption text-danger-600">{check.detail}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
