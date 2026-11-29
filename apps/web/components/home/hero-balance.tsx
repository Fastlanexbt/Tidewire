'use client';

import { useState, useSyncExternalStore } from 'react';
import { ButtonLink } from '@/components/ui/button-link';
import { Drawer } from '@/components/ui/modal';
import type { WalletHomeView } from '@/lib/api';

const HIDE_KEY = 'tw-hide-balance';

/**
 * Whether the figure is hidden: kept in localStorage (this browser only), read through useSyncExternalStore so the server render
 * and the first client render agree (visible) and the stored choice applies right after. If storage is blocked, the choice is
 * held in memory for the visit.
 */
let memory: boolean | null = null;
const listeners = new Set<() => void>();
function readHidden(): boolean {
  if (memory !== null) return memory;
  try {
    return window.localStorage.getItem(HIDE_KEY) === '1';
  } catch {
    return false;
  }
}
function writeHidden(next: boolean): void {
  memory = next;
  try {
    window.localStorage.setItem(HIDE_KEY, next ? '1' : '0');
  } catch {
    // Not remembered beyond this visit; the toggle still works.
  }
  listeners.forEach((listener) => listener());
}
function subscribeHidden(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/**
 * The Home balance card: "Total balance" with an eye that hides or shows the figure, the figure itself ("USD 0.00": QUSDC is
 * counted as one dollar each), and an "Assets" pill that opens a bottom sheet with the QUSDC and QIE balances. With no wallet it
 * says so and offers to connect one. A balance that could not be read is "Unavailable", never zero. Whether the figure is hidden
 * is remembered in this browser only (a convenience; it never leaves the device).
 */
export function HeroBalance({ view }: { view: WalletHomeView }) {
  const hidden = useSyncExternalStore(subscribeHidden, readHidden, () => false);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const toggle = () => writeHidden(!hidden);

  const connected = view.primary !== null;
  const figure = !connected ? '0.00' : view.qusdc ? view.qusdc.display : null;
  return (
    <section aria-labelledby="total-balance" className="tw-card-dark rounded-[28px] p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <h2 id="total-balance" className="text-body font-medium text-text-inverse/80">
            Total balance
          </h2>
          <button
            type="button"
            onClick={toggle}
            aria-pressed={hidden}
            aria-label={hidden ? 'Show balance' : 'Hide balance'}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-text-inverse/80 hover:bg-white/10"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {hidden ? (
                <path d="M3 3l18 18M10.6 6.1A9.7 9.7 0 0 1 12 6c5 0 8.5 4 9.5 6-.4.8-1.1 1.8-2 2.8M6.5 7.5C4.4 8.9 3 10.9 2.5 12c1 2 4.5 6 9.5 6 1.5 0 2.8-.4 4-1M9.9 9.9a3 3 0 0 0 4.2 4.2" />
              ) : (
                <path d="M2.5 12C3.5 10 7 6 12 6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
              )}
            </svg>
          </button>
        </div>
        {connected ? (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setAssetsOpen(true)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/30 px-4 text-body font-medium text-text-inverse hover:bg-white/10"
          >
            Assets
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        ) : null}
      </div>

      <p className="t-amount mt-2 break-words text-text-inverse" aria-live="polite">
        <span className="mr-2 text-body-lg font-medium text-text-inverse/80">USD</span>
        <span className="text-[40px] font-semibold leading-[48px]">
          {hidden
            ? '••••••'
            : (figure ?? <span className="text-text-inverse/70">Unavailable</span>)}
        </span>
      </p>

      {connected ? null : (
        <div className="mt-5">
          <p className="mb-3 text-body text-text-inverse/80">
            Connect QIE Wallet or MetaMask to see your balance and to send and receive.
          </p>
          <ButtonLink href="/onboarding" variant="white" size="lg" className="w-full sm:w-auto">
            Connect a wallet
          </ButtonLink>
        </div>
      )}

      {connected ? (
        <Drawer
          open={assetsOpen}
          onClose={() => setAssetsOpen(false)}
          title="Assets"
          description="What your wallets hold on QIE Mainnet."
          side="bottom"
        >
          <ul className="divide-y divide-border border-y border-border">
            <li className="flex min-h-14 items-center justify-between gap-4 py-3">
              <span className="font-medium text-text">{view.tokenSymbol}</span>
              <span className="t-amount font-medium text-text">
                {view.qusdc ? view.qusdc.display : 'Unavailable'}
              </span>
            </li>
            <li className="flex min-h-14 items-center justify-between gap-4 py-3">
              <span className="font-medium text-text">QIE</span>
              <span className="t-amount font-medium text-text">{view.qie ?? 'Unavailable'}</span>
            </li>
          </ul>
          <p className="mt-3 text-caption text-text-muted">
            QIE pays the network fee of each transaction.
            {view.walletCount > 1
              ? ` Balances add up across your ${view.walletCount} wallets.`
              : ''}
          </p>
        </Drawer>
      ) : null}
    </section>
  );
}
