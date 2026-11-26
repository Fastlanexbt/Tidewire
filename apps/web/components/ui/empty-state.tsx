import type { ReactNode } from 'react';

/** Shown when a list or page has nothing yet. One calm sentence of why, and at most one next step. */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed border-border-strong bg-surface px-6 py-14 text-center">
      <span
        aria-hidden="true"
        className="mb-4 flex size-10 items-center justify-center rounded-full bg-brand-50 text-brand-600"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M3 12c3-4 6-4 9 0s6 4 9 0" strokeLinecap="round" />
          <path d="M3 17c3-4 6-4 9 0s6 4 9 0" strokeLinecap="round" opacity="0.5" />
        </svg>
      </span>
      <h2 className="text-h3 font-semibold text-text">{title}</h2>
      {description ? (
        <p className="mt-1 max-w-md text-body text-text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/** Shown when something failed to load. Says what happened in plain words and offers the retry. */
export function ErrorState({
  title = 'Something went wrong',
  description = 'We could not load this. Try again in a moment.',
  action,
  requestId,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  /** Quote this to support; shown small, never a stack trace. */
  requestId?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center rounded-lg border border-danger-600/30 bg-danger-50 px-6 py-12 text-center"
    >
      <h2 className="text-h3 font-semibold text-danger-600">{title}</h2>
      <p className="mt-1 max-w-md text-body text-text-muted">{description}</p>
      {requestId ? (
        <p className="mt-2 text-caption text-text-muted">
          Reference: <span className="font-mono">{requestId}</span>
        </p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
