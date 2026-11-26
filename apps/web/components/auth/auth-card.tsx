import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';

/**
 * The centered card every auth and onboarding page uses (DESIGN_SYSTEM §5: a 400px card with the logo, a heading,
 * the content and an optional footer line). The card is the page's one main landmark.
 */
export function AuthCard({
  title,
  subtitle,
  children,
  footer,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** The register form and onboarding hold more than a sign-in form does. */
  wide?: boolean;
}) {
  return (
    <main id="main" className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className={`w-full ${wide ? 'max-w-[30rem]' : 'max-w-[25rem]'}`}>
        <Link href="/" aria-label="Tidewire home" className="mb-6 flex justify-center">
          <Logo />
        </Link>
        <div className="rounded-xl border border-border bg-surface p-6 shadow-sm sm:p-8">
          <h1 className="text-h1 font-semibold text-text">{title}</h1>
          {subtitle ? <p className="mt-1 text-body text-text-muted">{subtitle}</p> : null}
          <div className="mt-6 space-y-5">{children}</div>
        </div>
        {footer ? <p className="mt-4 text-center text-body text-text-muted">{footer}</p> : null}
      </div>
    </main>
  );
}

export function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="t-caption flex items-center gap-3 text-text-muted" role="separator">
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
