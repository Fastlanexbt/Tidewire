/**
 * A tiny shared store that loads a value per key (a wallet address, "qie") and keeps it fresh while anything is looking at it.
 * One load serves every component that asks for the same key, so the wallet chip, the balance card and the swap page never
 * each hit the RPC on their own. The first subscriber starts it; it re-loads every `intervalMs` (skipped while the tab is hidden)
 * and on `refresh()`; the last unsubscribe stops it. No React in here: the hook wraps it with useSyncExternalStore.
 *
 * A failed re-load never wipes a good value: the last value stays and is marked `refreshFailed`. Only a key that has never
 * loaded is an `error`.
 */

export type Entry<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T; at: number; refreshFailed: boolean }
  | { status: 'error' };

export interface PollingStoreOptions<T, C> {
  load: (key: string, context: C) => Promise<T>;
  intervalMs: number;
  now?: () => number;
  /** Is it worth loading right now (false while the tab is in the background)? */
  isActive?: () => boolean;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

interface Slot<T, C> {
  entry: Entry<T>;
  listeners: Set<() => void>;
  context: C;
  timer: unknown;
  inFlight: Promise<void> | null;
  /** Bumped by every load so a slow, older answer cannot overwrite a newer one. */
  generation: number;
}

export function createPollingStore<T, C>(options: PollingStoreOptions<T, C>) {
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? ((fn, ms) => setInterval(fn, ms));
  const clearTimer =
    options.clearTimer ?? ((id) => clearInterval(id as ReturnType<typeof setInterval>));
  const slots = new Map<string, Slot<T, C>>();

  function emit(slot: Slot<T, C>, entry: Entry<T>) {
    slot.entry = entry;
    slot.listeners.forEach((listener) => listener());
  }

  function load(key: string): Promise<void> {
    const slot = slots.get(key);
    if (!slot) return Promise.resolve();
    if (slot.inFlight) return slot.inFlight;
    const generation = ++slot.generation;
    const run = (async () => {
      try {
        const value = await options.load(key, slot.context);
        if (generation === slot.generation)
          emit(slot, { status: 'ready', value, at: now(), refreshFailed: false });
      } catch {
        if (generation !== slot.generation) return;
        const previous = slot.entry;
        emit(
          slot,
          previous.status === 'ready' ? { ...previous, refreshFailed: true } : { status: 'error' },
        );
      } finally {
        slot.inFlight = null;
      }
    })();
    slot.inFlight = run;
    return run;
  }

  return {
    /** Starts (or joins) the loading of `key`. `context` is whatever `load` needs (the RPC client); the latest one wins. */
    subscribe(key: string, context: C, listener: () => void): () => void {
      let slot = slots.get(key);
      if (!slot) {
        slot = {
          entry: { status: 'loading' },
          listeners: new Set(),
          context,
          timer: null,
          inFlight: null,
          generation: 0,
        };
        slots.set(key, slot);
      }
      slot.context = context;
      slot.listeners.add(listener);
      if (slot.listeners.size === 1) {
        void load(key);
        slot.timer = setTimer(() => {
          if (options.isActive?.() ?? true) void load(key);
        }, options.intervalMs);
      }
      return () => {
        const current = slots.get(key);
        if (!current) return;
        current.listeners.delete(listener);
        if (current.listeners.size === 0) {
          clearTimer(current.timer);
          slots.delete(key);
        }
      };
    },
    get(key: string): Entry<T> | undefined {
      return slots.get(key)?.entry;
    },
    /** Loads `key` now, or every key being watched. Resolves when the load has finished. */
    async refresh(key?: string): Promise<void> {
      if (key !== undefined) return load(key);
      await Promise.all([...slots.keys()].map((k) => load(k)));
    },
  };
}

export type PollingStore<T, C> = ReturnType<typeof createPollingStore<T, C>>;
