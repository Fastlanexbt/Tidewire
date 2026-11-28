import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';

/**
 * A full-page calm status screen (404, 500, wrong place): the logo, a mono code, a title, one explaining sentence and
 * one or two actions. No illustration, no jargon, never a stack trace. Server-safe (no hooks).
 */
export function StatusPage({
  code,
  title,
  children,
  actions,
  errorId,
}: {
  code: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
  /** An opaque id support can look up; shown small. */
  errorId?: string;
}) {
  return (
    <main
      id="main"
      className="tw-wash flex min-h-screen flex-col items-center justify-center px-4 py-12 text-center"
    >
      <div className="tw-nav-pill mb-10 w-fit gap-0 !px-5 !py-2.5">
        <Logo />
      </div>
      <p className="t-eyebrow text-text-muted">{code}</p>
      <h1 className="mt-4 text-[clamp(32px,5vw,44px)] font-semibold leading-tight tracking-[-0.035em] text-text">
        {title}
      </h1>
      <p className="mt-4 max-w-md text-body-lg text-text-muted">{children}</p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">{actions}</div>
      {errorId ? (
        <p className="t-eyebrow mt-8 text-text-muted">
          Error id <span className="font-mono normal-case tracking-normal">{errorId}</span>
        </p>
      ) : null}
    </main>
  );
}
