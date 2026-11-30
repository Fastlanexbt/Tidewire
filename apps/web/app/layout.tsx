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

const SITE_TITLE = 'Tidewire: a payments app built on QIE';
const SITE_DESCRIPTION =
  'Invoice clients, send money and get paid in QUSDC on QIE. You see every fee first, and your keys stay on your device.';

/** The address link previews resolve against, from APP_URL (never written in code). Missing or invalid: Next's own default. */
function metadataBase(): URL | undefined {
  try {
    return process.env.APP_URL ? new URL(process.env.APP_URL) : undefined;
  } catch {
    return undefined;
  }
}

export const metadata: Metadata = {
  metadataBase: metadataBase(),
  title: { default: SITE_TITLE, template: '%s · Tidewire' },
  description: SITE_DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: 'Tidewire',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: { card: 'summary', title: SITE_TITLE, description: SITE_DESCRIPTION },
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
