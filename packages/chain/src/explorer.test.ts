import { describe, expect, it } from 'vitest';
import { addressUrl, explorerBaseUrl, txUrl } from './index';

describe('explorer links', () => {
  it('builds QIE Mainnet transaction and address links', () => {
    expect(explorerBaseUrl(1990)).toBe('https://mainnet.qie.digital');
    expect(txUrl(1990, '0xabc')).toBe('https://mainnet.qie.digital/tx/0xabc');
    expect(addressUrl(1990, '0xdef')).toBe('https://mainnet.qie.digital/address/0xdef');
  });

  it('returns null where there is no explorer (local chain, unknown chains)', () => {
    expect(txUrl(31337, '0xabc')).toBeNull();
    expect(addressUrl(31337, '0xdef')).toBeNull();
    expect(explorerBaseUrl(1983)).toBeNull();
  });
});
