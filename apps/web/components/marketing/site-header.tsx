import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { ButtonLink } from '@/components/ui/button-link';

const LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#features', label: 'Features' },
  { href: '#fees', label: 'Fees' },
  { href: '#built-on-qie', label: 'Built on QIE' },
  { href: '#faq', label: 'FAQ' },
];

/** Landing header: logo, in-page links (hidden on phones), Sign in and the primary call to action. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-bg">
      <div className="mx-auto flex h-header max-w-content items-center justify-between gap-4 px-4 lg:px-8">
        <Link href="/" aria-label="Tidewire home">
          <Logo />
        </Link>
        <nav aria-label="Page sections" className="hidden items-center gap-6 md:flex">
          {LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-sm text-body font-medium text-text-muted hover:text-text"
            >
              {link.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <ButtonLink href="/login" variant="ghost" size="sm">
            Sign in
          </ButtonLink>
          <ButtonLink href="/register" size="sm">
            Start free
          </ButtonLink>
        </div>
      </div>
    </header>
  );
}
