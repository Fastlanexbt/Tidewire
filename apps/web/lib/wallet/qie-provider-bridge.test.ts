import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectState } from './button-state';
import { QIE_WALLET_RDNS } from './connectors';
import { BRIDGE_UUID, bridgeWindowQie } from './qie-provider-bridge';
import type { BridgeWindow } from './qie-provider-bridge';

/** A page: an EventTarget with an optional `window.qie`, recording every EIP-6963 announcement. */
function fakePage(qie?: { request?: unknown }) {
  const target = new EventTarget();
  const win: BridgeWindow = {
    qie,
    addEventListener: (t, l) => target.addEventListener(t, l),
    removeEventListener: (t, l) => target.removeEventListener(t, l),
    dispatchEvent: (e) => target.dispatchEvent(e),
  };
  const announced: { rdns: string; name: string; uuid: string; provider: unknown }[] = [];
  target.addEventListener('eip6963:announceProvider', (e) => {
    const d = (e as CustomEvent).detail;
    announced.push({ ...d.info, provider: d.provider });
  });
  return { win, target, announced };
}
const provider = { request: async () => null };

describe('QIE Wallet bridge: window.qie becomes an EIP-6963 announcement of me.qiewallet', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('announces window.qie as QIE Wallet when nothing announced it, after a short grace period', () => {
    const { win, announced } = fakePage(provider);
    const stop = bridgeWindowQie(win);
    vi.advanceTimersByTime(200);
    expect(announced).toHaveLength(0); // the real wallet gets a moment to announce itself first
    vi.advanceTimersByTime(400);
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({
      rdns: QIE_WALLET_RDNS,
      name: 'QIE Wallet',
      uuid: BRIDGE_UUID,
      provider,
    });
    stop();
  });

  it('does nothing when the real wallet announces me.qiewallet itself (no duplicate)', () => {
    const { win, target, announced } = fakePage(provider);
    const stop = bridgeWindowQie(win);
    target.dispatchEvent(
      new CustomEvent('eip6963:announceProvider', {
        detail: {
          info: { rdns: QIE_WALLET_RDNS, name: 'QIE Wallet', uuid: 'x', icon: '' },
          provider,
        },
      }),
    );
    vi.advanceTimersByTime(10_000);
    expect(announced.filter((a) => a.uuid === BRIDGE_UUID)).toHaveLength(0);
    stop();
  });

  it('is not fooled by another wallet announcing: Rabby alone does not stop the bridge', () => {
    const { win, target, announced } = fakePage(provider);
    const stop = bridgeWindowQie(win);
    target.dispatchEvent(
      new CustomEvent('eip6963:announceProvider', {
        detail: {
          info: { rdns: 'io.rabby', name: 'Rabby Wallet', uuid: 'r', icon: '' },
          provider: {},
        },
      }),
    );
    vi.advanceTimersByTime(1000);
    expect(announced.map((a) => a.rdns)).toEqual(['io.rabby', QIE_WALLET_RDNS]);
    stop();
  });

  it('finds window.qie when the extension injects it late', () => {
    const { win, announced } = fakePage(undefined);
    const stop = bridgeWindowQie(win);
    vi.advanceTimersByTime(2000);
    expect(announced).toHaveLength(0);
    win.qie = provider;
    vi.advanceTimersByTime(500);
    expect(announced.map((a) => a.rdns)).toEqual([QIE_WALLET_RDNS]);
    stop();
  });

  it('announces nothing when there is no window.qie or it is not a provider, and gives up', () => {
    const none = fakePage(undefined);
    const stopNone = bridgeWindowQie(none.win);
    const notProvider = fakePage({});
    const stopNot = bridgeWindowQie(notProvider.win);
    vi.advanceTimersByTime(20_000);
    expect(none.announced).toHaveLength(0);
    expect(notProvider.announced).toHaveLength(0);
    stopNone();
    stopNot();
  });

  it('answers a later requestProvider (the EIP-6963 handshake) once bridged', () => {
    const { win, target, announced } = fakePage(provider);
    const stop = bridgeWindowQie(win);
    vi.advanceTimersByTime(600);
    target.dispatchEvent(new Event('eip6963:requestProvider'));
    expect(announced.filter((a) => a.uuid === BRIDGE_UUID)).toHaveLength(2);
    stop();
    target.dispatchEvent(new Event('eip6963:requestProvider'));
    expect(announced.filter((a) => a.uuid === BRIDGE_UUID)).toHaveLength(2); // stopped: silent
  });

  it('the announced wallet is listed FIRST, ahead of Rabby and MetaMask', () => {
    const wallets = [
      { id: 'io.rabby', name: 'Rabby Wallet' },
      { id: 'io.metamask', name: 'MetaMask' },
      { id: QIE_WALLET_RDNS, name: 'QIE Wallet' },
    ];
    const state = connectState({
      wallets,
      status: 'disconnected',
      expectedChainId: 1990,
      switching: false,
    });
    expect(state.kind === 'idle' && state.wallets.map((w) => w.name)).toEqual([
      'QIE Wallet',
      'MetaMask',
      'Rabby Wallet',
    ]);
  });
});
