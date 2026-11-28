import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, Inter_Tight } from 'next/font/google';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

// Inter Tight (400, 500, 600) for text and amounts, IBM Plex Mono (400, 500) for labels. Both are self-hosted at build
// time by next/font and exposed as the CSS variables tokens.css builds --font-sans and --font-mono from.
const sans = Inter_Tight({
  weight: ['400', '500', '600'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter-tight',
});
const mono = IBM_Plex_Mono({
  weight: ['400', '500'],
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-plex-mono',
});

export const metadata: Metadata = {
  title: { default: 'Tidewire: borderless payments on QIE', template: '%s · Tidewire' },
  description:
    'Invoice global clients and pay your team anywhere, in digital dollars on QIE. Non-custodial: Tidewire never holds your money.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page is rendered per request so Next can stamp its own scripts with the nonce from the middleware's
  // Content-Security-Policy (SECURITY_AND_COMPLIANCE §6). A prerendered page would carry scripts the CSP blocks.
  await headers();
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-md"
        >
          Skip to content
        </a>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
