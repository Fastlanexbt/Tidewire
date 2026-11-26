import { describe, expect, it } from 'vitest';
import { QUSDC_MAINNET_ADDRESS, tokenNote } from './token-info';

describe('tokenNote: what the checkout may honestly say about the token', () => {
  it('says "Verified" only for the documented QUSDC address on QIE Mainnet (any letter case)', () => {
    expect(tokenNote(1990, QUSDC_MAINNET_ADDRESS).kind).toBe('verified');
    expect(tokenNote(1990, QUSDC_MAINNET_ADDRESS.toLowerCase()).kind).toBe('verified');
  });

  it('never verifies an impostor that also calls itself QUSDC (docs list two)', () => {
    for (const impostor of [
      '0x88aBC76fd8e3d725139Ecc6BB75582aA3f14ec2D',
      '0xc2e433C144B934368640804402cB48924289CB30',
    ]) {
      expect(tokenNote(1990, impostor).kind).toBe('unverified');
    }
  });

  it('calls the local token a test token and an unknown network unverified', () => {
    expect(tokenNote(31337, '0x5FbDB2315678afecb367f032d93F642f64180aa3').kind).toBe('test');
    expect(tokenNote(1, QUSDC_MAINNET_ADDRESS).kind).toBe('unverified');
  });
});
