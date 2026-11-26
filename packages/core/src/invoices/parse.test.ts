import { describe, expect, it } from 'vitest';
import {
  formatInvoiceNumber,
  formatQuantityMilli,
  formatTaxRateBps,
  InvoiceNumberError,
  parseQuantityMilli,
  parseTaxRateBps,
} from './parse';

describe('quantity (stored ×1000)', () => {
  it('parses whole and decimal quantities with integer math', () => {
    expect(parseQuantityMilli('1')).toBe(1000);
    expect(parseQuantityMilli('1.5')).toBe(1500);
    expect(parseQuantityMilli('0.001')).toBe(1);
    expect(parseQuantityMilli(' 2.25 ')).toBe(2250);
  });
  it('refuses zero, negatives, four decimals, exponents and nonsense', () => {
    for (const bad of ['0', '0.000', '-1', '1.0001', '1e3', '', '1,5', 'abc', '99999999']) {
      expect(() => parseQuantityMilli(bad), bad).toThrow(InvoiceNumberError);
    }
  });
  it('formats back without trailing zeros', () => {
    expect(formatQuantityMilli(1500)).toBe('1.5');
    expect(formatQuantityMilli(2000)).toBe('2');
    expect(formatQuantityMilli(250)).toBe('0.25');
    expect(formatQuantityMilli(1)).toBe('0.001');
  });
});

describe('tax rate (basis points)', () => {
  it('parses percentages up to two decimals; blank means 0', () => {
    expect(parseTaxRateBps('7.5')).toBe(750);
    expect(parseTaxRateBps('8.25')).toBe(825);
    expect(parseTaxRateBps('')).toBe(0);
    expect(parseTaxRateBps('100')).toBe(10_000);
  });
  it('refuses more than 100%, three decimals and negatives', () => {
    for (const bad of ['100.01', '101', '7.555', '-1', '7,5']) {
      expect(() => parseTaxRateBps(bad), bad).toThrow(InvoiceNumberError);
    }
  });
  it('formats back', () => {
    expect(formatTaxRateBps(750)).toBe('7.5');
    expect(formatTaxRateBps(0)).toBe('0');
    expect(formatTaxRateBps(825)).toBe('8.25');
  });
});

describe('invoice numbers', () => {
  it('pads the sequence', () => {
    expect(formatInvoiceNumber('INV', 7)).toBe('INV-0007');
    expect(formatInvoiceNumber('INV', 12345)).toBe('INV-12345');
  });
});
