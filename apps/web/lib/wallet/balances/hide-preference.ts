'use client';

import { useSyncExternalStore } from 'react';

const HIDE_KEY = 'tw-hide-balance';

/**
 * Whether the big balance figure is hidden: kept in localStorage (this browser only), read through useSyncExternalStore so the server
 * render and the first client render agree (visible) and the stored choice applies right after. If storage is blocked, the choice is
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

export function useHideBalance(): { hidden: boolean; toggle: () => void } {
  const hidden = useSyncExternalStore(subscribeHidden, readHidden, () => false);
  return { hidden, toggle: () => writeHidden(!hidden) };
}
