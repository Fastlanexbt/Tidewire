import { describe, expect, it } from 'vitest';
import { OWN_WALLET_MESSAGE, payerIsMerchant, sameWallet } from './self-pay';

const MERCHANT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

describe('a merchant cannot pay from their own receiving wallet', () => {
  it('is the same wallet however the letters are cased', () => {
    expect(payerIsMerchant(MERCHANT, MERCHANT)).toBe(true);
    expect(payerIsMerchant(MERCHANT.toLowerCase(), MERCHANT)).toBe(true);
    expect(payerIsMerchant(MERCHANT, MERCHANT.toUpperCase().replace('0X', '0x'))).toBe(true);
  });

  it('another wallet may pay', () => {
    expect(payerIsMerchant('0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', MERCHANT)).toBe(false);
  });

  it('a missing address on either side never blocks (and never matches)', () => {
    expect(payerIsMerchant(undefined, MERCHANT)).toBe(false);
    expect(payerIsMerchant(MERCHANT, null)).toBe(false);
    expect(sameWallet('', '')).toBe(false);
    expect(sameWallet(undefined, undefined)).toBe(false);
  });

  it('the message says what to do, in plain words (no jargon)', () => {
    expect(OWN_WALLET_MESSAGE).toMatch(/receives this payment/);
    expect(OWN_WALLET_MESSAGE).toMatch(/switch to a different account/);
    expect(OWN_WALLET_MESSAGE).not.toMatch(/gas|wei|nonce/i);
  });
});
