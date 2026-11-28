import type { ReactNode } from 'react';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';

/**
 * The frame of every public content page (/docs, /evidence, /security, /privacy, /terms): the floating nav pill, one flat
 * white card on the off-white page with an eyebrow, a big heading and a reading column of about 65 characters, then the
 * footer. Server-rendered, no client code beyond the nav. The text inside uses the `tw-prose` styles (pages.css).
 */
export function PageShell({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="tw-page">
        <div className="mx-auto max-w-[960px] px-4 pb-20 pt-28 sm:pt-32 lg:px-8">
          <article aria-labelledby="page-title" className="tw-page-card">
            <div>
              <p className="t-eyebrow text-text-muted">{eyebrow}</p>
              <h1 id="page-title" className="t-section mt-4 text-text">
                {title}
              </h1>
              {intro ? (
                <p className="mt-5 max-w-[65ch] text-body-lg text-text-muted">{intro}</p>
              ) : null}
            </div>
            <div className="tw-prose mt-10">{children}</div>
          </article>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
