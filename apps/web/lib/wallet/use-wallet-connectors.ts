'use client';

import { useSyncExternalStore } from 'react';
import { useConnectors } from 'wagmi';

const subscribe = () => () => undefined;

/** False while the page is being hydrated (the browser must draw exactly what the server drew), true afterwards. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * The wallet connectors to LIST. Wallets announce themselves (EIP-6963) as soon as the page starts, which can be before a
 * lazily hydrated part of the page (behind a Suspense boundary) has hydrated; if that part drew the announced wallets, it would
 * not match the server's HTML (React error 418). Until hydration is done this returns only what the server drew (the generic
 * "injected" entry), then the full list.
 */
export function useWalletConnectors() {
  const all = useConnectors();
  const hydrated = useHydrated();
  return hydrated ? all : all.filter((c) => c.id === 'injected');
}
