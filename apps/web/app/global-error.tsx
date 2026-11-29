'use client';

import './globals.css';

/**
 * The last resort: the root layout itself failed, so this page brings its own <html> and <body>. It uses the shared
 * stylesheet (system fonts, since next/font is part of the layout that failed) and says only what a person needs: a calm line,
 * a short Ref that matches the server log, "Try again" and "Go to home". Plain elements only: nothing here may depend on the
 * code that just failed.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const ref = (error.digest ?? '')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 6)
    .toLowerCase();
  return (
    <html lang="en">
      <body>
        <main
          id="main"
          className="tw-wash flex min-h-screen flex-col items-center justify-center px-4 py-12 text-center"
        >
          <p className="t-eyebrow text-text-muted">500</p>
          <h1 className="mt-4 text-[clamp(32px,5vw,44px)] font-semibold leading-tight tracking-[-0.035em] text-text">
            Something went wrong
          </h1>
          <p className="mt-4 max-w-md text-body-lg text-text-muted">
            Nothing was sent or taken from your wallet. Try again in a moment.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={reset}
              className="inline-flex h-12 items-center justify-center rounded-button bg-brand-600 px-6 text-body-lg font-semibold text-text-inverse hover:bg-brand-700"
            >
              Try again
            </button>
            {/* A plain link (not next/link): the router itself may be what failed. */}
            <a
              href="/"
              className="inline-flex h-12 items-center justify-center rounded-button border border-border-strong bg-surface px-6 text-body-lg font-semibold text-text hover:bg-surface-2"
            >
              Go to home
            </a>
          </div>
          {ref ? (
            <p className="t-eyebrow mt-8 text-text-muted">
              Ref: <span className="font-mono normal-case tracking-normal">{ref}</span>
            </p>
          ) : null}
        </main>
      </body>
    </html>
  );
}
