import { describe, expect, it } from 'vitest';
import { chainFor, chains, hardhatLocal, qieMainnet } from './index';

describe('chains', () => {
  it('defines QIE Mainnet (1990) with the measured RPC order and the explorer', () => {
    expect(qieMainnet.id).toBe(1990);
    expect(qieMainnet.nativeCurrency.symbol).toBe('QIE');
    expect(qieMainnet.nativeCurrency.decimals).toBe(18);
    expect(qieMainnet.rpcUrls.default.http).toEqual([
      'https://rpc5mainnet.qie.digital/',
      'https://rpc1mainnet.qie.digital/',
      'https://rpc2mainnet.qie.digital/',
      'https://rpc3mainnet.qie.digital/',
      'https://rpc4mainnet.qie.digital/',
    ]);
    expect(qieMainnet.blockExplorers?.default.url).toBe('https://mainnet.qie.digital');
  });

  it('defines the local Hardhat chain (31337)', () => {
    expect(hardhatLocal.id).toBe(31337);
    expect(hardhatLocal.rpcUrls.default.http).toEqual(['http://127.0.0.1:8545']);
  });

  it('knows exactly two chains and no testnet', () => {
    expect(Object.keys(chains).sort()).toEqual(['1990', '31337']);
    expect(chainFor(1990)).toBe(qieMainnet);
    expect(chainFor(31337)).toBe(hardhatLocal);
    for (const unsupported of [1983, 1, 11155111]) {
      expect(() => chainFor(unsupported)).toThrow(/Unsupported chain/);
    }
  });
});
