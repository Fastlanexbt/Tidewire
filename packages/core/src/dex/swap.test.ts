import { encodeFunctionData, maxUint256, parseAbi } from 'viem';
import { describe, expect, it } from 'vitest';
import { QiedexError } from './qiedex';
import type { Quote, SwapBuild } from './qiedex';
import { planSwap } from './swap';
import type { SwapInput } from './swap';
import { SWAP_GAS_RESERVE_WEI, isSwapPair, resolveSwapAsset } from './swap-pairs';

/** The general swap planner: both directions, and every field QIEDEX could get wrong. */

const ROUTER = '0x08cd2e72e156d8563b4351eb4065c262a9f553ef';
const QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';
const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const OTHER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const WQIE = '0x0087904D95BEe9E5F24dc8852804b547981A9139';
const NOW = 1_800_000_000;
const DEADLINE = NOW + 600;

const abi = parseAbi([
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);

const settlement = { address: QUSDC, symbol: 'QUSDC', decimals: 6 };
const baseInput = (over: Partial<SwapInput> = {}): SwapInput => ({
  from: 'QIE',
  to: 'QUSDC',
  amountInUnits: 1_000_000_000_000_000_000n,
  wallet: WALLET,
  chainId: 1990,
  settlement,
  router: ROUTER,
  nowSeconds: NOW,
  ...over,
});

const tokenIn = (native: boolean) => ({
  address: native ? '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' : QUSDC,
  symbol: native ? 'QIE' : 'QUSDC',
  decimals: native ? 18 : 6,
  status: 'verified',
  isNative: native,
});

/** A build the way QIEDEX answers for QIE in (nativeIn) or QUSDC in. `over` overrides single fields to simulate a wrong answer. */
function build(
  nativeIn: boolean,
  over: Partial<SwapBuild> = {},
  amountIn = 1_000_000_000_000_000_000n,
): SwapBuild {
  const minOut = 167_079n;
  const data = nativeIn
    ? encodeFunctionData({
        abi,
        functionName: 'swapExactETHForTokens',
        args: [minOut, [WQIE, QUSDC], WALLET, BigInt(DEADLINE)],
      })
    : encodeFunctionData({
        abi,
        functionName: 'swapExactTokensForETH',
        args: [amountIn, minOut, [QUSDC, WQIE], WALLET, BigInt(DEADLINE)],
      });
  const approveData = encodeFunctionData({
    abi,
    functionName: 'approve',
    args: [ROUTER, amountIn],
  });
  return {
    tradeType: 'exactIn',
    tokenIn: tokenIn(nativeIn),
    tokenOut: tokenIn(!nativeIn),
    amountIn: amountIn.toString(),
    amountOut: '167919',
    minAmountOut: minOut.toString(),
    maxAmountIn: amountIn.toString(),
    slippageBps: 50,
    priceImpactPct: 0.004,
    totalCostPct: 0.304,
    poolFeePct: 0.3,
    path: [],
    warnings: [{ code: 'INSUFFICIENT_BALANCE', severity: 'danger', message: 'balance' }],
    requiresConfirmation: true,
    router: ROUTER,
    spender: nativeIn ? null : ROUTER,
    method: nativeIn ? 'swapExactETHForTokens' : 'swapExactTokensForETH',
    sizeGuidance: { maxUsdFor3PctImpact: 130 },
    quotedAt: NOW,
    recipient: WALLET.toLowerCase(),
    deadline: DEADLINE,
    tx: {
      to: ROUTER,
      data,
      value: nativeIn ? `0x${amountIn.toString(16)}` : '0x0',
      chainId: 1990,
      from: WALLET,
    },
    approval: nativeIn
      ? null
      : {
          needed: true,
          spender: ROUTER,
          amount: amountIn.toString(),
          tx: { to: QUSDC, data: approveData, value: '0x0', chainId: 1990, from: WALLET },
        },
    ...over,
  };
}

function dex(swap: SwapBuild | (() => never), quote?: Partial<Quote>, verified = [QUSDC]) {
  const calls: { quote: unknown[]; swap: unknown[] } = { quote: [], swap: [] };
  return {
    calls,
    client: {
      verifiedTokens: async () => ({
        tokens: verified.map((address) => ({
          chainId: 1990,
          address,
          symbol: 'QUSDC',
          decimals: 6,
        })),
      }),
      quote: async (p: unknown) => {
        calls.quote.push(p);
        return { ...(typeof swap === 'function' ? swap() : swap), ...quote } as Quote;
      },
      swap: async (p: unknown) => {
        calls.swap.push(p);
        return typeof swap === 'function' ? swap() : swap;
      },
    },
  };
}

describe('the pair list', () => {
  it('QIE and the settlement token are a pair in either order, nothing else is', () => {
    expect(isSwapPair('QIE', 'QUSDC')).toBe(true);
    expect(isSwapPair('QUSDC', 'QIE')).toBe(true);
    expect(isSwapPair('QIE', 'QIE')).toBe(false);
    expect(isSwapPair('QIE', 'DOGE')).toBe(false);
  });

  it('QUSDC resolves to the deployment’s token (its address and symbol), QIE to the native coin', () => {
    const context = {
      chainId: 31337,
      settlement: { address: '0xabc', symbol: 'mQUSDC', decimals: 6 },
    };
    expect(resolveSwapAsset('QUSDC', context)).toMatchObject({
      symbol: 'mQUSDC',
      native: false,
      address: '0xabc',
    });
    expect(resolveSwapAsset('QIE', context)).toMatchObject({
      symbol: 'QIE',
      native: true,
      address: null,
      decimals: 18,
    });
    expect(resolveSwapAsset('DOGE', context)).toBeNull();
  });
});

describe('QIE to the token (exact input, native in)', () => {
  it('returns the plan: one transaction, the minimum and the fee, and the QIE the wallet must hold', async () => {
    const d = dex(build(true));
    const plan = await planSwap(d.client, baseInput());
    expect(plan).toMatchObject({
      available: true,
      approval: null,
      expectedOutUnits: '167919',
      minOutUnits: '167079',
      slippageBps: 50,
      poolFeePct: 0.3,
      priceImpactBps: 0,
      tx: { to: ROUTER, valueWei: '1000000000000000000', chainId: 1990 },
    });
    if (plan.available) {
      expect(plan.qieNeededWei).toBe(
        (1_000_000_000_000_000_000n + SWAP_GAS_RESERVE_WEI).toString(),
      );
      expect(plan.from.native).toBe(true);
      expect(plan.to.symbol).toBe('QUSDC');
    }
    // Tidewire, not the browser, names the tokens, the recipient and the sender.
    expect(d.calls.swap[0]).toMatchObject({
      tokenIn: 'QIE',
      tokenOut: QUSDC,
      recipient: WALLET,
      from: WALLET,
      approve: 'exact',
    });
  });

  it('refuses a transaction that sends a different amount of QIE', async () => {
    const plan = await planSwap(
      dex(build(true, { tx: { ...build(true).tx, value: '0x1bc16d674ec80000' } })).client,
      baseInput(),
    );
    expect(plan).toMatchObject({ available: false, reason: 'unsupported_route' });
  });
});

describe('the token to QIE (exact input, token in, with the approval)', () => {
  const input = baseInput({ from: 'QUSDC', to: 'QIE', amountInUnits: 1_000_000n });

  it('returns the exact-amount approval first, then the swap', async () => {
    const plan = await planSwap(dex(build(false, {}, 1_000_000n)).client, input);
    expect(plan).toMatchObject({
      available: true,
      tx: { valueWei: '0' },
      approval: { amountUnits: '1000000', spender: ROUTER, tx: { to: QUSDC, valueWei: '0' } },
    });
    if (plan.available) {
      // From a token only the network-fee reserve is needed in QIE.
      expect(plan.qieNeededWei).toBe(SWAP_GAS_RESERVE_WEI.toString());
      expect(plan.from.symbol).toBe('QUSDC');
      expect(plan.to.native).toBe(true);
    }
  });

  it('no approval step when the allowance already covers it', async () => {
    const b = build(false, {}, 1_000_000n);
    const plan = await planSwap(
      dex({
        ...b,
        approval: {
          ...(b.approval as NonNullable<SwapBuild['approval']>),
          needed: false,
          tx: null,
        },
      }).client,
      input,
    );
    expect(plan).toMatchObject({ available: true, approval: null });
  });

  it('refuses an UNLIMITED approval (it must be for exactly the amount)', async () => {
    const b = build(false, {}, 1_000_000n);
    const bad = encodeFunctionData({ abi, functionName: 'approve', args: [ROUTER, maxUint256] });
    const approval = {
      ...(b.approval as NonNullable<SwapBuild['approval']>),
      tx: {
        ...(b.approval!.tx as NonNullable<NonNullable<SwapBuild['approval']>['tx']>),
        data: bad,
      },
    };
    expect(await planSwap(dex({ ...b, approval }).client, input)).toMatchObject({
      available: false,
      reason: 'unsupported_route',
    });
  });

  it('refuses an approval for another spender, or on another contract', async () => {
    const b = build(false, {}, 1_000_000n);
    const tx = b.approval!.tx as NonNullable<NonNullable<SwapBuild['approval']>['tx']>;
    const toOther = encodeFunctionData({ abi, functionName: 'approve', args: [OTHER, 1_000_000n] });
    for (const approval of [
      { ...b.approval!, tx: { ...tx, data: toOther } },
      { ...b.approval!, tx: { ...tx, to: OTHER } },
      { ...b.approval!, tx: null },
    ]) {
      expect(await planSwap(dex({ ...b, approval }).client, input)).toMatchObject({
        available: false,
        reason: 'unsupported_route',
      });
    }
  });
});

describe('every other field is re-checked', () => {
  const cases: [string, Partial<SwapBuild>][] = [
    ['another router', { router: OTHER }],
    ['a transaction to another contract', { tx: { ...build(true).tx, to: OTHER } }],
    ['another network', { tx: { ...build(true).tx, chainId: 1 } }],
    ['the result going to another wallet', { recipient: OTHER }],
    ['an exact-output swap', { tradeType: 'exactOut' }],
    ['another router method', { method: 'swapETHForExactTokens' }],
    ['another amount', { amountIn: '2000000000000000000' }],
    ['another slippage', { slippageBps: 500 }],
    ['an unverified output token', { tokenOut: { ...tokenIn(false), status: 'unverified' } }],
    ['another output token', { tokenOut: { ...tokenIn(false), address: OTHER } }],
    ['a danger warning', { warnings: [{ code: 'HONEYPOT', severity: 'danger', message: 'x' }] }],
    ['no quoted minimum', { minAmountOut: null }],
    ['a different quoted minimum', { minAmountOut: '1' }],
    [
      'an expired deadline',
      {
        tx: {
          ...build(true).tx,
          data: encodeFunctionData({
            abi,
            functionName: 'swapExactETHForTokens',
            args: [167_079n, [WQIE, QUSDC], WALLET, BigInt(NOW - 5)],
          }),
        },
      },
    ],
    [
      'calldata that pays another wallet',
      {
        tx: {
          ...build(true).tx,
          data: encodeFunctionData({
            abi,
            functionName: 'swapExactETHForTokens',
            args: [167_079n, [WQIE, QUSDC], OTHER, BigInt(DEADLINE)],
          }),
        },
      },
    ],
    [
      'calldata that buys another token',
      {
        tx: {
          ...build(true).tx,
          data: encodeFunctionData({
            abi,
            functionName: 'swapExactETHForTokens',
            args: [167_079n, [WQIE, OTHER], WALLET, BigInt(DEADLINE)],
          }),
        },
      },
    ],
    ['unreadable calldata', { tx: { ...build(true).tx, data: '0xdeadbeef' } }],
  ];
  for (const [name, over] of cases) {
    it(`refuses ${name}`, async () => {
      const plan = await planSwap(dex(build(true, over)).client, baseInput());
      expect(plan).toMatchObject({ available: false, reason: 'unsupported_route' });
    });
  }
});

describe('blocks and limits', () => {
  it('a price impact over 3% is refused with the size that would work', async () => {
    const plan = await planSwap(dex(build(true, { priceImpactPct: 3.5 })).client, baseInput());
    expect(plan).toMatchObject({
      available: false,
      reason: 'price_impact',
      maxUsdFor3PctImpact: 130,
    });
    expect((plan as { message: string }).message).toContain('about $130');
  });

  it('exactly 3% is allowed', async () => {
    expect(
      await planSwap(dex(build(true, { priceImpactPct: 3 })).client, baseInput()),
    ).toMatchObject({ available: true });
  });

  it('a token that is not on the verified list turns swapping off', async () => {
    expect(await planSwap(dex(build(true), undefined, []).client, baseInput())).toMatchObject({
      available: false,
      reason: 'token_unverified',
    });
  });

  it('QIEDEX unreachable is a calm "not available", not an error', async () => {
    const down = dex(() => {
      throw new QiedexError('network', 'down');
    });
    expect(await planSwap(down.client, baseInput())).toMatchObject({
      available: false,
      reason: 'dex_unavailable',
    });
  });

  it('an unknown pair, a zero amount, a bad address and an out-of-range slippage are refused before QIEDEX is asked', async () => {
    const d = dex(build(true));
    expect(await planSwap(d.client, baseInput({ to: 'DOGE' }))).toMatchObject({
      reason: 'pair_unsupported',
    });
    expect(await planSwap(d.client, baseInput({ from: 'QIE', to: 'QIE' }))).toMatchObject({
      reason: 'pair_unsupported',
    });
    expect(await planSwap(d.client, baseInput({ amountInUnits: 0n }))).toMatchObject({
      reason: 'amount_invalid',
    });
    expect(await planSwap(d.client, baseInput({ wallet: '0x123' }))).toMatchObject({
      reason: 'amount_invalid',
    });
    expect(await planSwap(d.client, baseInput({ slippageBps: 5000 }))).toMatchObject({
      reason: 'amount_invalid',
    });
    expect(await planSwap(d.client, baseInput({ slippageBps: 0 }))).toMatchObject({
      reason: 'amount_invalid',
    });
    expect(d.calls.quote).toHaveLength(0);
  });
});
