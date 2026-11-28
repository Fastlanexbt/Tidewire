import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { QiePassBadge } from './qie-pass-badge';
import type { PassStatus } from '@tidewire/core/identity';

/**
 * The public page chrome for /i, /p and /r: a centered, mobile-first column (480px max) with the merchant's name and
 * logo at the top (org-branded) and a small "Powered by Tidewire" line at the bottom. No app navigation, no account.
 */
export function CheckoutFrame({
  organizationName,
  logoUrl,
  children,
  wide = false,
  passStatus = 'unknown',
}: {
  organizationName: string;
  logoUrl?: string | null;
  children: ReactNode;
  /** The QIE ID / QIE Pass adapter's answer for the merchant. Only a real "verified" shows a badge; the default shows none. */
  passStatus?: PassStatus;
  /** The invoice page shows the paper beside/below the card, so it gets more width on large screens. */
  wide?: boolean;
}) {
  return (
    <main
      id="main"
      className={`mx-auto flex min-h-dvh w-full flex-col gap-5 px-4 py-6 sm:py-10 ${
        wide ? 'max-w-3xl' : 'max-w-[30rem]'
      }`}
    >
      <header className="flex items-center gap-3">
        {logoUrl ? (
          <img
            src={logoUrl}
            alt=""
            className="size-10 rounded-input border border-border object-contain"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-input bg-brand-600 text-h3 font-semibold text-text-inverse"
          >
            {organizationName.trim().charAt(0).toUpperCase() || '·'}
          </span>
        )}
        <div>
          <p className="text-caption text-text-muted">Payment to</p>
          <p className="text-h3 font-semibold text-text">{organizationName}</p>
          <QiePassBadge status={passStatus} />
        </div>
      </header>
      {children}
      <footer className="mt-auto pt-4 text-center text-caption text-text-muted">
        <span className="inline-flex items-center gap-2">
          Powered by <Logo className="!text-body" />
        </span>
        <p className="mt-1">
          Payments go straight from your wallet to the merchant. Tidewire never holds the money.
        </p>
      </footer>
    </main>
  );
}
