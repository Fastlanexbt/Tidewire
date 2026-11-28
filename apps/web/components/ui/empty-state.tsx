import type { ReactNode } from 'react';

/** Shown when a list or page has nothing yet. One calm sentence of why, and at most one next step. No illustration. */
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
    <div className="flex flex-col items-center rounded-card border border-dashed border-border-strong bg-surface px-6 py-14 text-center">
      <h2 className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-text">{title}</h2>
      {description ? (
        <p className="mt-1.5 max-w-md text-body-lg text-text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}

/** Shown when something failed to load: a calm panel with the message, a retry, and the error id if there is one. */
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
      className="flex flex-col items-center rounded-card border border-border-strong bg-surface px-6 py-12 text-center"
    >
      <span
        aria-hidden="true"
        className="mb-4 flex size-10 items-center justify-center rounded-full bg-danger-50 text-danger-600"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M12 8v5M12 16.5h.01" />
        </svg>
      </span>
      <h2 className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-text">{title}</h2>
      <p className="mt-1.5 max-w-md text-body-lg text-text-muted">{description}</p>
      {requestId ? (
        <p className="t-eyebrow mt-3 text-text-muted">
          Error id <span className="font-mono normal-case tracking-normal">{requestId}</span>
        </p>
      ) : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
