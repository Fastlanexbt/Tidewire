import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { ButtonLink } from '@/components/ui/button-link';
import {
  FOOTER_COPYRIGHT,
  FOOTER_DISCLAIMER,
  FOOTER_TAGLINE,
  footerColumns,
  repoHref,
} from '@/lib/footer-config';
import type { FooterLink } from '@/lib/footer-config';

/**
 * The dark footer for every public page. All of its content comes from `lib/footer-config.ts`. The disclaimer is the
 * wording the product requirements fix (PRD §9); it stays on every public page, smaller, under the divider.
 */

function FooterAnchor({ link }: { link: FooterLink }) {
  if (link.external) {
    return (
      <a href={link.href} target="_blank" rel="noreferrer noopener" className="tw-foot-link">
        {link.label}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  // mailto: and plain addresses stay ordinary anchors; internal routes and sections use the router.
  if (link.href.startsWith('mailto:')) {
    return (
      <a href={link.href} className="tw-foot-link">
        {link.label}
      </a>
    );
  }
  return (
    <Link href={link.href} className="tw-foot-link">
      {link.label}
    </Link>
  );
}

function GithubIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="currentColor">
      <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.35 1.08 2.92.83.09-.65.35-1.08.63-1.33-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02A9.56 9.56 0 0 1 12 6.8c.85 0 1.7.11 2.5.34 1.9-1.29 2.74-1.02 2.74-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2z" />
    </svg>
  );
}

export function SiteFooter() {
  const columns = footerColumns();
  const repo = repoHref();
  return (
    <footer className="tw-footer" aria-label="Site footer">
      <div className="mx-auto max-w-content px-4 pb-8 pt-14 lg:px-8 lg:pt-16">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <div className="max-w-sm space-y-6">
            <Logo tone="light" />
            <p className="text-body-lg text-brand-100">{FOOTER_TAGLINE}</p>
            <ButtonLink href="/register" variant="white" size="lg">
              Open your account
            </ButtonLink>
          </div>

          <nav
            aria-label="Footer"
            className="grid grid-cols-1 gap-x-8 gap-y-10 min-[640px]:grid-cols-2 lg:grid-cols-3"
          >
            {columns.map((column) => (
              <div key={column.heading}>
                <h2 className="t-eyebrow text-brand-200">{column.heading}</h2>
                <ul className="mt-4 space-y-1">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <FooterAnchor link={link} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="mt-12 border-t border-text-inverse/15 pt-6">
          <p
            data-testid="non-custodial-disclaimer"
            className="max-w-3xl text-caption text-brand-200"
          >
            {FOOTER_DISCLAIMER}
          </p>
          <div className="mt-5 grid items-center gap-3 text-body text-brand-100 sm:grid-cols-3">
            <p>{FOOTER_COPYRIGHT}</p>
            <div className="sm:flex sm:justify-center">
              {repo ? (
                <a
                  href={repo}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="tw-foot-icon"
                  aria-label="Tidewire on GitHub (opens in a new tab)"
                >
                  <GithubIcon />
                </a>
              ) : null}
            </div>
            <p className="sm:text-right">
              <Link href="/#built-on-qie" className="tw-foot-link">
                Built on QIE
              </Link>
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
