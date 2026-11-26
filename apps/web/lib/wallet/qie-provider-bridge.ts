import { QIE_WALLET_RDNS } from './connectors';

/**
 * QIE Wallet is documented (QIE_ECOSYSTEM.md §2) as announcing itself through EIP-6963 as `me.qiewallet` AND as
 * exposing a dedicated provider at `window.qie`. wagmi discovers wallets only through EIP-6963, so a QIE Wallet that
 * has `window.qie` but does not announce (or announces late, or not under that id) was invisible while another wallet
 * that does announce (Rabby, MetaMask) showed up alone.
 *
 * This bridge closes that gap without a second discovery path: when `window.qie` exists and no `me.qiewallet`
 * announcement has arrived, it announces `window.qie` itself in the EIP-6963 format. From there the existing code
 * treats it like any announced wallet: one entry, id `me.qiewallet`, ranked FIRST. If the real wallet does announce,
 * wagmi already holds that rdns and ignores a second one, so there is never a duplicate. Browser-only; it touches no
 * wallet request and signs nothing.
 */

type Listener = (event: Event) => void;

/** The few things of `window` this needs (so it can be tested with a plain EventTarget). */
export interface BridgeWindow {
  qie?: { request?: unknown } | undefined;
  addEventListener(type: string, listener: Listener): void;
  removeEventListener(type: string, listener: Listener): void;
  dispatchEvent(event: Event): boolean;
}

export interface BridgeOptions {
  /** How long to give the real wallet to announce itself before announcing `window.qie` for it. */
  graceMs?: number;
  /** How often to look for `window.qie` (extensions can inject after the page starts). */
  pollMs?: number;
  /** Stop looking after this long. */
  giveUpMs?: number;
}

/** A fixed, valid UUIDv4 so the same announcement is never registered twice. */
export const BRIDGE_UUID = '6f0d6c0e-4b9b-4c35-9a52-0c3a1b7e51d2';
/** A small neutral icon (EIP-6963 requires one): a rounded square with a Q. Not QIE's logo. */
const ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0f766e"/><text x="16" y="22" font-size="18" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="#fff">Q</text></svg>',
  );

const hasRequest = (p: BridgeWindow['qie']): boolean =>
  typeof p === 'object' && p !== null && typeof p.request === 'function';

/** Starts the bridge; returns a function that stops it. */
export function bridgeWindowQie(win: BridgeWindow, options: BridgeOptions = {}): () => void {
  const { graceMs = 400, pollMs = 250, giveUpMs = 6000 } = options;
  let realAnnounced = false;
  let bridged = false;
  let stopped = false;

  const onAnnounce: Listener = (event) => {
    const rdns = (event as CustomEvent<{ info?: { rdns?: string } }>).detail?.info?.rdns;
    if (rdns === QIE_WALLET_RDNS && !bridged) realAnnounced = true;
  };
  const announceBridged = () => {
    const detail = Object.freeze({
      info: Object.freeze({
        uuid: BRIDGE_UUID,
        name: 'QIE Wallet',
        icon: ICON,
        rdns: QIE_WALLET_RDNS,
      }),
      provider: win.qie,
    });
    win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  };
  // The EIP-6963 handshake: a page asks, wallets answer. Answer too, once bridged.
  const onRequest: Listener = () => {
    if (bridged && hasRequest(win.qie)) announceBridged();
  };

  win.addEventListener('eip6963:announceProvider', onAnnounce);
  win.addEventListener('eip6963:requestProvider', onRequest);
  // Ask every wallet to announce now, so a real QIE Wallet that does announce is seen before we step in.
  win.dispatchEvent(new Event('eip6963:requestProvider'));

  const startedAt = Date.now();
  const timer = setInterval(() => {
    const elapsed = Date.now() - startedAt;
    if (stopped || realAnnounced || bridged || elapsed >= giveUpMs) return stop();
    if (elapsed >= graceMs && hasRequest(win.qie)) {
      bridged = true;
      announceBridged();
      stop(true);
    }
  }, pollMs);

  /** `keepListening`: after bridging, still answer later requestProvider events. */
  function stop(keepListening = false) {
    clearInterval(timer);
    if (keepListening) return;
    stopped = true;
    win.removeEventListener('eip6963:announceProvider', onAnnounce);
    win.removeEventListener('eip6963:requestProvider', onRequest);
  }

  return () => {
    stop();
    win.removeEventListener('eip6963:announceProvider', onAnnounce);
    win.removeEventListener('eip6963:requestProvider', onRequest);
  };
}
