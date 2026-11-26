import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { QIE_WALLET_URL } from '@/lib/wallet/connectors';

/**
 * Footer for the marketing pages. The disclaimer is the wording the product requirements fix (PRD §9) and it is
 * on every public page, because it is the most important sentence about what Tidewire is and is not.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto max-w-content space-y-8 px-4 py-12 lg:px-8">
        <div className="flex flex-col justify-between gap-8 md:flex-row">
          <div className="max-w-sm space-y-3">
            <Logo />
            <p className="text-body text-text-muted">
              Invoice global clients and pay your team anywhere, in digital dollars on QIE.
            </p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-10 gap-y-3 text-body">
            <Link href="/register" className="font-medium text-text hover:underline">
              Create an account
            </Link>
            <Link href="/login" className="font-medium text-text hover:underline">
              Sign in
            </Link>
            <a
              href={QIE_WALLET_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="font-medium text-text hover:underline"
            >
              Get QIE Wallet
            </a>
          </nav>
        </div>
        <p
          data-testid="non-custodial-disclaimer"
          className="border-t border-border pt-6 text-caption text-text-muted"
        >
          Tidewire is non-custodial software. Payments move directly between wallets on QIE
          Blockchain. Tidewire does not hold funds or provide banking services.
        </p>
      </div>
    </footer>
  );
}
