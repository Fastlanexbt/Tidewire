import type { Config } from 'wagmi';

/**
 * "Has wagmi finished deciding whether a wallet is connected after a page load?" With server rendering wagmi starts as
 * `disconnected` for a moment before it restores the remembered wallet, and a screen that believed that moment would flash
 * "Connect a wallet" at someone whose wallet is about to be there. This store says "not decided yet" until either
 *   - wagmi has nothing remembered (`recentConnectorId` is empty): a visitor with no wallet is decided at once, or
 *   - wagmi's status has left `disconnected` (it is reconnecting, or connected), or
 *   - 5 seconds have passed (a remembered wallet that never answers must not hold the screen forever).
 * It is a plain external store (one per wagmi config), read with `useSyncExternalStore`.
 */

const GIVE_UP_MS = 5_000;

interface Entry {
  restored: boolean;
  listeners: Set<() => void>;
  stop: (() => void) | null;
}
const entries = new WeakMap<Config, Entry>();

function entryOf(config: Config): Entry {
  let entry = entries.get(config);
  if (!entry) {
    entry = { restored: config.state.status !== 'disconnected', listeners: new Set(), stop: null };
    entries.set(config, entry);
  }
  return entry;
}

function start(config: Config, entry: Entry): void {
  if (entry.stop || entry.restored) return;
  const settle = () => {
    if (entry.restored) return;
    entry.restored = true;
    entry.stop?.();
    entry.stop = null;
    for (const listener of entry.listeners) listener();
  };
  const unsubscribe = config.subscribe(
    (state) => state.status,
    (status) => {
      if (status !== 'disconnected') settle();
    },
  );
  const timer = setTimeout(settle, GIVE_UP_MS);
  entry.stop = () => {
    unsubscribe();
    clearTimeout(timer);
  };
  void Promise.resolve(config.storage?.getItem('recentConnectorId'))
    .then((id) => {
      if (!id) settle();
    })
    .catch(settle);
}

export function subscribeRestored(config: Config, listener: () => void): () => void {
  const entry = entryOf(config);
  entry.listeners.add(listener);
  start(config, entry);
  return () => {
    entry.listeners.delete(listener);
  };
}

export const isRestored = (config: Config): boolean => entryOf(config).restored;
