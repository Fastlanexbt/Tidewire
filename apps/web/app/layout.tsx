import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import type { Metadata, Viewport } from 'next';
import { Instrument_Serif } from 'next/font/google';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

// Instrument Serif is for the landing headline only (DESIGN_SYSTEM §2); it is self-hosted at build time.
const display = Instrument_Serif({
  weight: '400',
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-instrument-serif',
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
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${display.variable}`}>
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
