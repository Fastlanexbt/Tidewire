import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { Card } from '@/components/ui/card';
import { StepIndicator } from './step-indicator';

/**
 * The centered card every auth and onboarding page uses (DESIGN_SYSTEM §5: a 400px card with the logo, a heading,
 * the content and an optional footer line). The card is the page's one main landmark. The logo sits in the same frosted
 * pill as the landing nav, and the card is the reskin's soft card (radius 28, pale wash, very soft shadow).
 */
export function AuthCard({
  title,
  subtitle,
  children,
  footer,
  wide = false,
  step,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** The register form and onboarding hold more than a sign-in form does. */
  wide?: boolean;
  /** Where this screen is on the sign-up path (1 account type, 2 details, 3 verify email, 4 connect wallet). */
  step?: 1 | 2 | 3 | 4;
}) {
  return (
    <main id="main" className="tw-wash flex min-h-screen flex-col items-center px-4 pb-10 pt-6">
      <Link
        href="/"
        aria-label="Tidewire home"
        className="tw-nav-pill w-fit gap-0 !px-5 !py-2.5 shadow-pill"
      >
        <Logo />
      </Link>
      <div className="flex w-full flex-1 items-center justify-center py-8">
        <div className={`w-full ${wide ? 'max-w-[30rem]' : 'max-w-[25rem]'}`}>
          {step ? <StepIndicator current={step} /> : null}
          <Card variant="soft" className="sm:!p-8">
            <h1 className="text-h1 font-semibold tracking-[-0.03em] text-text">{title}</h1>
            {subtitle ? <p className="mt-1 text-body text-text-muted">{subtitle}</p> : null}
            <div className="mt-6 space-y-5">{children}</div>
          </Card>
          {footer ? <p className="mt-5 text-center text-body text-text-muted">{footer}</p> : null}
        </div>
      </div>
    </main>
  );
}

export function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="t-eyebrow flex items-center gap-3 text-text-muted" role="separator">
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
