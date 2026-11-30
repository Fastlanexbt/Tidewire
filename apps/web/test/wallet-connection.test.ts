import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appChainId } from '@/lib/wallet/app-chain';
import { autoSwitchKey, deriveConnection } from '@/lib/wallet/connection';
import type { ConnectionInput } from '@/lib/wallet/connection';
import { clearSwitchError, getSwitchState, requestSwitchToApp } from '@/lib/wallet/network-switch';
import type { Eip1193Provider } from '@/lib/wallet/switch-chain';

/**
 * The one wallet connection (lib/wallet/connection.ts) and the one way to move a wallet to QIE Mainnet
 * (lib/wallet/network-switch.ts), with fake wallets. Every wallet kind reaches them the same way, through wagmi: QIE Wallet,
 * MetaMask, Rabby, Coinbase Wallet, WalletConnect, any injected EIP-1193 provider and the Tidewire Wallet.
 */

const APP = appChainId();
const ADDRESS = '0x2EA7C820e68f32A7b48b5E73454bcCA93A2F1603';
const input = (over: Partial<ConnectionInput> = {}): ConnectionInput => ({
  hydrated: true,
  restored: true,
  status: 'connected',
  address: ADDRESS,
  chainId: APP,
  appChainId: APP,
  ...over,
});

describe('the connection state (one answer for every screen)', () => {
  it('(a) disconnected: no wallet, the only state that says "Connect a wallet"', () => {
    const c = deriveConnection(
      input({ status: 'disconnected', address: undefined, chainId: undefined }),
    );
    expect(c).toMatchObject({
      state: 'disconnected',
      connected: false,
      settling: false,
      address: undefined,
    });
  });

  it('(b) wrong chain: a wallet IS connected, so it is "wrong_network", never "disconnected"', () => {
    const c = deriveConnection(input({ chainId: 1 }));
    expect(c).toMatchObject({
      state: 'wrong_network',
      connected: true,
      onChain: false,
      wrongNetwork: true,
      address: ADDRESS,
    });
  });

  it('connected on the app chain', () => {
    expect(deriveConnection(input())).toMatchObject({
      state: 'connected',
      connected: true,
      onChain: true,
      wrongNetwork: false,
    });
  });

  it('the Tidewire Wallet and an injected MetaMask-style wallet look the same to the screens (both are wagmi connections)', () => {
    // Which wallet it is does not change the state: only the address, the status and the chain do.
    const local = deriveConnection(input());
    const injected = deriveConnection(
      input({ address: '0x1111111111111111111111111111111111111111' }),
    );
    expect({ ...local, address: 0 }).toEqual({ ...injected, address: 0 });
  });

  it('a reload is "loading" (a skeleton), never "disconnected": hydrating, connecting and reconnecting', () => {
    for (const over of [
      { hydrated: false },
      // wagmi starts "disconnected" for a moment before it restores the remembered wallet: that moment is not an answer
      { restored: false, status: 'disconnected' as const, address: undefined },
      { status: 'connecting' as const, address: undefined },
      { status: 'reconnecting' as const, address: undefined },
      { hydrated: false, status: 'disconnected' as const, address: undefined },
    ]) {
      const c = deriveConnection(input(over));
      expect(c, JSON.stringify(over)).toMatchObject({
        state: 'loading',
        settling: true,
        connected: false,
      });
    }
  });

  it('a "connected" status without an address is not a connection', () => {
    expect(deriveConnection(input({ address: undefined })).state).toBe('disconnected');
  });

  it('asks the wallet to switch on its own once per wallet and chain, only when it is on another chain', () => {
    const wrong = deriveConnection(input({ chainId: 1 }));
    expect(autoSwitchKey(wrong)).toBe(`${ADDRESS.toLowerCase()}:1`);
    expect(autoSwitchKey(deriveConnection(input()))).toBeNull();
    expect(
      autoSwitchKey(deriveConnection(input({ status: 'disconnected', address: undefined }))),
    ).toBeNull();
    expect(autoSwitchKey(deriveConnection(input({ hydrated: false, chainId: 1 })))).toBeNull();
    // Another wallet, or the same wallet on yet another chain, is a new question.
    expect(autoSwitchKey(deriveConnection(input({ chainId: 56 })))).not.toBe(autoSwitchKey(wrong));
  });
});

describe('one source of truth: no screen keeps its own copy of the wallet connection', () => {
  const web = path.resolve(import.meta.dirname, '..');
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (['node_modules', '.next', 'test'].includes(name)) return [];
      return statSync(full).isDirectory()
        ? walk(full)
        : /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)
          ? [full]
          : [];
    });
  const sources = ['app', 'components', 'lib'].flatMap((d) => walk(path.join(web, d)));
  const rel = (f: string) => path.relative(web, f).split(path.sep).join('/');
  const code = (f: string) =>
    readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1');
  const using = (pattern: RegExp) =>
    sources
      .filter((f) => pattern.test(code(f)))
      .map(rel)
      .sort();

  it("wagmi's connection state (useAccount, useDisconnect, useSwitchChain, useChainId) is read in exactly one file", () => {
    expect(
      using(/\b(useAccount|useDisconnect|useSwitchChain|useChainId|useConnection)\s*\(/),
    ).toEqual(['lib/wallet/use-wallet-connection.ts']);
  });

  it('only the connect screens and the local wallet host start a connection (useConnect)', () => {
    expect(using(/\buseConnect\s*\(/)).toEqual([
      'components/app/wallet-chip.tsx',
      'components/wallet/local/local-wallet-host.tsx',
      'components/wallet/wallet-connect-button.tsx',
    ]);
  });

  it('a chain switch is requested in one place (network-switch.ts), never by a screen calling switchToChain itself', () => {
    expect(using(/\bswitchToChain\s*\(/)).toEqual([
      'lib/wallet/network-switch.ts',
      'lib/wallet/switch-chain.ts',
    ]);
  });

  it('the screens that sign read the connection through the hook', () => {
    for (const file of [
      'components/payments/send-sign.tsx',
      'components/batches/batch-sign.tsx',
      'components/checkout/checkout-pay.tsx',
      'components/swap/swap-panel.tsx',
      'components/send/send-form.tsx',
      'components/send/send-money.tsx',
      'components/app/wallet-chip.tsx',
      'components/app/network-banner.tsx',
      'components/wallet/wallet-link.tsx',
      'components/wallet/wallet-connect-button.tsx',
      'lib/wallet/balances/use-wallet-balances.ts',
    ]) {
      expect(readFileSync(path.join(web, file), 'utf8'), file).toContain('useWalletConnection');
    }
  });

  it('the providers mount the automatic switch once', () => {
    expect(readFileSync(path.join(web, 'components/providers.tsx'), 'utf8')).toContain(
      '<WalletNetworkGuard />',
    );
  });
});

/** A wallet that records its requests and answers from a script. */
function wallet(
  script: {
    chainId?: string;
    switch?: Array<'ok' | 4001 | 4902 | 500>;
    add?: 'ok' | 4001 | 500;
  } = {},
) {
  const calls: Array<{ method: string; params?: unknown[] }> = [];
  const switches = [...(script.switch ?? ['ok'])];
  const provider: Eip1193Provider = {
    async request(args) {
      calls.push(args);
      if (args.method === 'eth_chainId') return script.chainId ?? '0x1';
      if (args.method === 'wallet_switchEthereumChain') {
        const next = switches.shift() ?? 'ok';
        if (next !== 'ok') throw Object.assign(new Error('refused'), { code: next });
        return null;
      }
      if (args.method === 'wallet_addEthereumChain') {
        if (script.add && script.add !== 'ok')
          throw Object.assign(new Error('refused'), { code: script.add });
        return null;
      }
      return null;
    },
  };
  return { provider, calls, methods: () => calls.map((c) => c.method) };
}

describe('moving the wallet to QIE Mainnet', () => {
  beforeEach(() => clearSwitchError());

  it('asks the wallet to switch (wallet_switchEthereumChain) and is done when it says yes', async () => {
    const w = wallet();
    const result = await requestSwitchToApp(async () => w.provider);
    expect(result).toEqual({ ok: true, added: false });
    expect(w.methods()).toEqual(['eth_chainId', 'wallet_switchEthereumChain']);
    expect(w.calls[1]?.params).toEqual([{ chainId: `0x${APP.toString(16)}` }]);
    expect(getSwitchState()).toEqual({ switching: false, error: null });
  });

  it("a wallet that does not know the chain (4902) gets wallet_addEthereumChain with QIE Mainnet's own parameters, then switches", async () => {
    const w = wallet({ switch: [4902, 'ok'] });
    const result = await requestSwitchToApp(async () => w.provider);
    expect(result).toEqual({ ok: true, added: true });
    expect(w.methods()).toEqual([
      'eth_chainId',
      'wallet_switchEthereumChain',
      'wallet_addEthereumChain',
      'wallet_switchEthereumChain',
    ]);
    const added = (w.calls[2]?.params?.[0] ?? {}) as {
      chainId: string;
      nativeCurrency: { symbol: string };
      rpcUrls: string[];
      blockExplorerUrls?: string[];
    };
    expect(added.chainId).toBe(`0x${APP.toString(16)}`);
    // QIE Mainnet is added with the symbol QIE; the local test chain keeps its own (ETH).
    expect(added.nativeCurrency.symbol).toBe(APP === 1990 ? 'QIE' : 'ETH');
    expect(added.rpcUrls.length).toBeGreaterThan(0);
    if (APP === 1990) expect(added.blockExplorerUrls).toEqual(['https://mainnet.qie.digital']);
  });

  it('a wallet already on the app chain is never asked (no second prompt after the connect button switched it)', async () => {
    const w = wallet({ chainId: `0x${APP.toString(16)}` });
    expect(await requestSwitchToApp(async () => w.provider)).toEqual({ ok: true, added: false });
    expect(w.methods()).toEqual(['eth_chainId']);
  });

  it('two callers at once (the automatic switch and a button) share ONE request', async () => {
    const w = wallet();
    const [a, b] = await Promise.all([
      requestSwitchToApp(async () => w.provider),
      requestSwitchToApp(async () => w.provider),
    ]);
    expect(a).toEqual(b);
    expect(w.methods().filter((m) => m === 'wallet_switchEthereumChain')).toHaveLength(1);
  });

  it('a person who says no gets calm words, and the shared error says so for every button', async () => {
    const w = wallet({ switch: [4001] });
    const result = await requestSwitchToApp(async () => w.provider);
    expect(result).toEqual({
      ok: false,
      reason: 'rejected',
      message: 'You cancelled the network switch.',
    });
    expect(getSwitchState()).toEqual({
      switching: false,
      error: 'You cancelled the network switch.',
    });
    clearSwitchError();
    expect(getSwitchState().error).toBeNull();
  });

  it('a wallet that breaks gives a plain message, never a raw error', async () => {
    const result = await requestSwitchToApp(async () => {
      throw new Error('provider exploded: 0xdeadbeef');
    });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(getSwitchState())).not.toMatch(/exploded|0xdeadbeef/);
    expect(getSwitchState().error).toMatch(/did not switch networks/);
  });

  it('tells every listener when it starts and when it ends', async () => {
    const seen: boolean[] = [];
    const { subscribeSwitchState } = await import('@/lib/wallet/network-switch');
    const off = subscribeSwitchState(() => seen.push(getSwitchState().switching));
    const w = wallet();
    await requestSwitchToApp(async () => w.provider);
    off();
    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
    vi.clearAllMocks();
  });
});
