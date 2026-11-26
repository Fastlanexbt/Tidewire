import { describe, expect, it } from 'vitest';
import { connectState, walletErrorMessage } from './button-state';
import { dedupeWallets, rankWallets, QIE_WALLET_RDNS } from './connectors';
import { parseChainId, switchToChain, toHexChainId } from './switch-chain';
import type { ChainParams, Eip1193Provider } from './switch-chain';

const QIE: ChainParams = {
  id: 1990,
  name: 'QIE Mainnet',
  nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 },
  rpcUrls: ['https://rpc5mainnet.qie.digital/'],
  explorerUrl: 'https://mainnet.qie.digital',
};

/** A scripted wallet: each call consumes the next scripted outcome. */
function fakeProvider(script: (Error | { code: number } | 'ok')[]) {
  const calls: { method: string; params?: unknown[] }[] = [];
  const provider: Eip1193Provider = {
    async request(args) {
      calls.push(args);
      const next = script.shift() ?? 'ok';
      if (next === 'ok') return null;
      throw Object.assign(new Error('wallet error'), next);
    },
  };
  return { provider, calls };
}

describe('wallet ordering (EIP-6963)', () => {
  const wallets = [
    { id: 'io.metamask', name: 'MetaMask' },
    { id: 'com.coinbase.wallet', name: 'Coinbase Wallet' },
    { id: QIE_WALLET_RDNS, name: 'QIE Wallet' },
    { id: 'injected', name: 'Injected' },
  ];

  it('lists QIE Wallet first (rdns me.qiewallet), then MetaMask, then the rest alphabetically', () => {
    expect(rankWallets(wallets).map((w) => w.name)).toEqual([
      'QIE Wallet',
      'MetaMask',
      'Coinbase Wallet',
      'Injected',
    ]);
  });

  it('does not mutate its input', () => {
    const copy = structuredClone(wallets);
    rankWallets(wallets);
    expect(wallets).toEqual(copy);
  });

  it('drops the generic Injected entry when a named wallet exists, and keeps it when it is the only one', () => {
    expect(dedupeWallets(wallets).map((w) => w.id)).not.toContain('injected');
    expect(dedupeWallets([{ id: 'injected', name: 'Injected' }])).toHaveLength(1);
  });
});

describe('chain id helpers', () => {
  it("hex-encodes ids and parses the wallet's lowercase hex back to numbers", () => {
    expect(toHexChainId(1990)).toBe('0x7c6'); // the value in BLOCKCHAIN_ARCHITECTURE.md §7
    expect(toHexChainId(31337)).toBe('0x7a69');
    expect(parseChainId('0x7c6')).toBe(1990);
    expect(parseChainId('0X7C6')).toBe(1990);
    expect(parseChainId('1990')).toBeNull();
    expect(parseChainId(undefined)).toBeNull();
  });
});

describe('switchToChain: switch, then 4902 → addEthereumChain', () => {
  it('a wallet that already knows the chain just switches', async () => {
    const { provider, calls } = fakeProvider(['ok']);
    expect(await switchToChain(provider, QIE)).toEqual({ ok: true, added: false });
    expect(calls).toEqual([
      { method: 'wallet_switchEthereumChain', params: [{ chainId: '0x7c6' }] },
    ]);
  });

  it('on 4902 it adds the chain with its name, RPC, explorer and native currency, then switches again', async () => {
    const { provider, calls } = fakeProvider([{ code: 4902 }, 'ok', 'ok']);
    expect(await switchToChain(provider, QIE)).toEqual({ ok: true, added: true });
    expect(calls.map((c) => c.method)).toEqual([
      'wallet_switchEthereumChain',
      'wallet_addEthereumChain',
      'wallet_switchEthereumChain',
    ]);
    expect(calls[1]?.params?.[0]).toEqual({
      chainId: '0x7c6',
      chainName: 'QIE Mainnet',
      nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 },
      rpcUrls: ['https://rpc5mainnet.qie.digital/'],
      blockExplorerUrls: ['https://mainnet.qie.digital'],
    });
  });

  it('finds the 4902 code however the wallet nests it (cause, or data.originalError)', async () => {
    for (const nested of [{ cause: { code: 4902 } }, { data: { originalError: { code: 4902 } } }]) {
      const { provider, calls } = fakeProvider([nested as never, 'ok', 'ok']);
      expect((await switchToChain(provider, QIE)).ok).toBe(true);
      expect(calls[1]?.method).toBe('wallet_addEthereumChain');
    }
  });

  it('a rejection (4001) is calm: not an error and it does not try to add the chain', async () => {
    const { provider, calls } = fakeProvider([{ code: 4001 }]);
    const r = await switchToChain(provider, QIE);
    expect(r).toEqual({
      ok: false,
      reason: 'rejected',
      message: 'You cancelled the network switch.',
    });
    expect(calls).toHaveLength(1);
  });

  it('rejecting the add prompt is also a calm cancellation', async () => {
    const { provider } = fakeProvider([{ code: 4902 }, { code: 4001 }]);
    expect(await switchToChain(provider, QIE)).toMatchObject({ ok: false, reason: 'rejected' });
  });

  it('any other failure is reported, never thrown', async () => {
    expect(await switchToChain(fakeProvider([{ code: -32603 }]).provider, QIE)).toMatchObject({
      ok: false,
      reason: 'failed',
    });
    expect(
      await switchToChain(fakeProvider([{ code: 4902 }, { code: -32603 }]).provider, QIE),
    ).toMatchObject({ ok: false, reason: 'failed' });
  });

  it('omits the explorer when the chain has none (local Hardhat)', async () => {
    const { provider, calls } = fakeProvider([{ code: 4902 }, 'ok', 'ok']);
    await switchToChain(provider, {
      ...QIE,
      id: 31337,
      name: 'Hardhat (local)',
      rpcUrls: ['http://127.0.0.1:8545'],
      explorerUrl: undefined,
    });
    expect(calls[1]?.params?.[0]).not.toHaveProperty('blockExplorerUrls');
  });
});

describe('connect button state (every state the component can show)', () => {
  const wallets = [
    { id: 'io.metamask', name: 'MetaMask' },
    { id: QIE_WALLET_RDNS, name: 'QIE Wallet' },
  ];
  const base = {
    wallets,
    status: 'disconnected' as const,
    expectedChainId: 1990,
    switching: false,
  };

  it('no wallet installed → install QIE Wallet', () => {
    expect(connectState({ ...base, wallets: [] })).toEqual({ kind: 'no-wallet' });
  });

  it('idle → the ranked wallets, QIE Wallet first', () => {
    const s = connectState(base);
    expect(s.kind).toBe('idle');
    if (s.kind === 'idle') expect(s.wallets.map((w) => w.name)).toEqual(['QIE Wallet', 'MetaMask']);
  });

  it('connecting and reconnecting show progress with the wallet name', () => {
    expect(connectState({ ...base, status: 'connecting', connectingWallet: 'QIE Wallet' })).toEqual(
      { kind: 'connecting', walletName: 'QIE Wallet' },
    );
    expect(connectState({ ...base, status: 'reconnecting' }).kind).toBe('connecting');
  });

  it('connected on the right network, on the wrong network, and while switching', () => {
    const connected = { ...base, status: 'connected' as const, address: '0xabc' };
    expect(connectState({ ...connected, chainId: 1990 })).toEqual({
      kind: 'connected',
      address: '0xabc',
    });
    expect(connectState({ ...connected, chainId: 1 })).toEqual({
      kind: 'wrong-network',
      address: '0xabc',
      expectedChainId: 1990,
    });
    expect(connectState({ ...connected, chainId: 1, switching: true })).toEqual({
      kind: 'switching',
      address: '0xabc',
    });
    expect(connectState({ ...connected, chainId: undefined }).kind).toBe('wrong-network');
  });

  it('an error keeps the wallet list so the person can retry', () => {
    const s = connectState({ ...base, error: 'nope' });
    expect(s.kind).toBe('error');
    if (s.kind === 'error') {
      expect(s.message).toBe('nope');
      expect(s.wallets[0]?.name).toBe('QIE Wallet');
    }
  });

  it('being connected wins over a stale error', () => {
    expect(
      connectState({ ...base, status: 'connected', address: '0xabc', chainId: 1990, error: 'old' })
        .kind,
    ).toBe('connected');
  });
});

describe('walletErrorMessage', () => {
  it('a user rejection (4001, or the usual wording) is calm', () => {
    for (const e of [
      { code: 4001 },
      { cause: { code: 4001 } },
      new Error('User rejected the request.'),
      new Error('user denied message signature'),
    ]) {
      expect(walletErrorMessage(e)).toMatch(/cancelled the request/);
    }
  });
  it('a pending request, and anything else, get their own plain message (no "gas", "nonce" or "wei")', () => {
    expect(walletErrorMessage({ code: -32002 })).toMatch(/already has a request open/);
    const other = walletErrorMessage(new Error('boom'));
    expect(other).toBe('Something went wrong with your wallet. Try again.');
    for (const m of [other, walletErrorMessage({ code: 4001 })])
      expect(m).not.toMatch(/\b(gas|nonce|wei)\b/i);
  });
});
