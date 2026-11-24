import { encodeFunctionData, getAbiItem, toFunctionSelector } from 'viem';
import { describe, expect, it } from 'vitest';
import { mockUsdcAbi, tidewireRouterAbi } from './index';

const names = (type: 'function' | 'event' | 'error') =>
  tidewireRouterAbi.filter((i) => i.type === type).map((i) => ('name' in i ? i.name : ''));

describe('tidewireRouterAbi (generated from the Hardhat artifacts)', () => {
  it('exposes the payment, payout and batch functions plus the quotes', () => {
    expect(names('function')).toEqual(
      expect.arrayContaining([
        'pay',
        'payout',
        'batchPayout',
        'quoteCollection',
        'quotePayout',
        'paused',
        'allowedTokens',
        'usedKeys',
      ]),
    );
  });

  it('exposes the three settlement events the indexer reads', () => {
    expect(names('event')).toEqual(
      expect.arrayContaining(['PaymentSettled', 'PayoutSettled', 'BatchSettled']),
    );
    const settled = getAbiItem({ abi: tidewireRouterAbi, name: 'PaymentSettled' });
    expect(settled?.type).toBe('event');
    // ref, payer and merchant are indexed; token, amount and fee are in the data.
    expect(
      settled && 'inputs' in settled
        ? settled.inputs.filter((i) => 'indexed' in i && i.indexed).map((i) => i.name)
        : [],
    ).toEqual(['ref', 'payer', 'merchant']);
  });

  it('exposes the custom errors the UI must translate', () => {
    expect(names('error')).toEqual(
      expect.arrayContaining([
        'AlreadySettled',
        'TokenNotAllowed',
        'ZeroAmount',
        'ZeroRef',
        'ZeroAddress',
        'EnforcedPause',
        'BatchTooLarge',
        'LengthMismatch',
        'EmptyBatch',
        'FeeTooHigh',
      ]),
    );
  });

  it('is typed `as const`: encoding a call type-checks and uses the right selector', () => {
    const data = encodeFunctionData({
      abi: tidewireRouterAbi,
      functionName: 'pay',
      args: [
        `0x${'11'.repeat(32)}`,
        '0x0000000000000000000000000000000000000001',
        '0x0000000000000000000000000000000000000002',
        1_000_000n,
      ],
    });
    expect(data.startsWith(toFunctionSelector('pay(bytes32,address,address,uint256)'))).toBe(true);
  });
});

describe('mockUsdcAbi', () => {
  it('has mint and the ERC-20 basics', () => {
    const fns = mockUsdcAbi
      .filter((i) => i.type === 'function')
      .map((i) => ('name' in i ? i.name : ''));
    expect(fns).toEqual(
      expect.arrayContaining(['mint', 'decimals', 'balanceOf', 'approve', 'transfer']),
    );
  });
});
