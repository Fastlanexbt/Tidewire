import { decodeFunctionData, getAddress, isAddress, parseAbi } from 'viem';
import { MAX_PRICE_IMPACT_BPS, isVerifiedToken, priceImpactBps } from './pay-with-qie';
import { NATIVE_QIE, QiedexError } from './qiedex';
import type { QiedexClient, SwapBuild } from './qiedex';
import {
  DEFAULT_SWAP_SLIPPAGE_BPS,
  MAX_SWAP_SLIPPAGE_BPS,
  SWAP_GAS_RESERVE_WEI,
  isSwapPair,
  resolveSwapAsset,
} from './swap-pairs';
import type { ResolvedSwapAsset, SettlementToken, SwapAssetId } from './swap-pairs';

/**
 * The general swap (Individual /swap and the Business swap page): QIE to a token or a token to QIE, an EXACT INPUT (the person
 * types how much they give; they see what they get and the minimum they can get), in both directions, through QIEDEX.
 *
 * QIEDEX is a third party, so nothing it builds is trusted blindly. Before the person is asked to sign anything, every field is
 * re-checked against what Tidewire asked for:
 *   - the pair is on the list (swap-pairs.ts) and the token is on QIEDEX's official verified list at the address Tidewire expects;
 *   - the route is the right method of the expected router, to the person's own wallet, on this chain;
 *   - the calldata decodes to exactly that call: the amount, a minimum that is the quote's minimum, the recipient, the path ends;
 *   - from a token: the approval is for exactly the amount, to the router, on the token contract (never "unlimited");
 *   - the price impact is at most 3% and there is no `danger` warning other than the balance one (the page checks the balance).
 */

const routerAbi = parseAbi([
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
]);
const erc20ApproveAbi = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
]);

const INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE';
const KEEP_GAS_RESERVE = 'KEEP_GAS_RESERVE';
/** The most one swap can ever move, whatever the quote says: a sanity bound (1,000,000 whole units of an 18-decimal asset is far below it). */
const MAX_SWAP_IN_UNITS = 10n ** 30n;

export type SwapBlock =
  | 'pair_unsupported'
  | 'token_unverified'
  | 'price_impact'
  | 'unsupported_route'
  | 'dex_unavailable'
  | 'amount_invalid';

export interface SwapTx {
  to: string;
  data: string;
  valueWei: string;
  chainId: number;
}

export type SwapPlan =
  | {
      available: true;
      from: { id: SwapAssetId; symbol: string; decimals: number; native: boolean };
      to: { id: SwapAssetId; symbol: string; decimals: number; native: boolean };
      /** From a token: sign this exact-amount approval first. Null from native QIE (and when the allowance already covers it). */
      approval: { tx: SwapTx; spender: string; amountUnits: string } | null;
      tx: SwapTx;
      amountInUnits: string;
      /** What the person should get, and the least they can get (the swap reverts below it). */
      expectedOutUnits: string;
      minOutUnits: string;
      slippageBps: number;
      priceImpactBps: number;
      /** The liquidity providers' fee in percent (0.3), and the fee plus the price impact together. */
      poolFeePct: number | null;
      totalCostPct: number;
      /** The QIE the wallet must hold: the QIE sent (from QIE) plus the network-fee reserve. */
      qieNeededWei: string;
      deadline: number;
      maxUsdFor3PctImpact: number | null;
    }
  | {
      available: false;
      reason: SwapBlock;
      message: string;
      maxUsdFor3PctImpact?: number | null;
    };

const blocked = (reason: SwapBlock, message: string, maxUsd?: number | null): SwapPlan => ({
  available: false,
  reason,
  message,
  maxUsdFor3PctImpact: maxUsd,
});

const lower = (s: string) => s.toLowerCase();

export interface SwapInput {
  from: SwapAssetId;
  to: SwapAssetId;
  /** How much of `from` is given, in its base units. */
  amountInUnits: bigint;
  /** The person's own wallet: it signs and receives. Never taken from QIEDEX. */
  wallet: string;
  chainId: number;
  settlement: SettlementToken;
  /** The QIEDEX router the swap must go through. */
  router: string;
  slippageBps?: number;
  nowSeconds: number;
}

type Dex = Pick<QiedexClient, 'quote' | 'swap' | 'verifiedTokens'>;

const impactMessage = (maxUsd: number | null | undefined): string =>
  maxUsd !== null && maxUsd !== undefined && maxUsd > 0
    ? `A swap this size is too big for QIE liquidity right now: up to about $${Math.floor(maxUsd)} works. Try a smaller amount.`
    : 'A swap this size is too big for QIE liquidity right now. Try a smaller amount.';

/** The token QIEDEX is told about: the symbol QIE for the native coin, the contract address otherwise. */
const dexToken = (asset: ResolvedSwapAsset): string =>
  asset.native ? NATIVE_QIE : (asset.address as string);

export async function planSwap(dex: Dex, input: SwapInput): Promise<SwapPlan> {
  if (!isSwapPair(input.from, input.to)) {
    return blocked('pair_unsupported', 'That pair cannot be swapped here.');
  }
  const context = { chainId: input.chainId, settlement: input.settlement };
  const from = resolveSwapAsset(input.from, context);
  const to = resolveSwapAsset(input.to, context);
  if (!from || !to) return blocked('pair_unsupported', 'That pair cannot be swapped here.');
  if (input.amountInUnits <= 0n || input.amountInUnits > MAX_SWAP_IN_UNITS) {
    return blocked('amount_invalid', 'Enter an amount to swap.');
  }
  if (!isAddress(input.wallet, { strict: false })) {
    return blocked('amount_invalid', 'The wallet address is not valid.');
  }
  const wallet = getAddress(input.wallet);
  const slippageBps = input.slippageBps ?? DEFAULT_SWAP_SLIPPAGE_BPS;
  if (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > MAX_SWAP_SLIPPAGE_BPS) {
    return blocked('amount_invalid', 'That slippage is not allowed.');
  }

  try {
    // 1. Every token contract involved must be on the official verified list.
    const verified = await dex.verifiedTokens();
    for (const asset of [from, to]) {
      if (!asset.native && !isVerifiedToken(verified, asset.address as string, input.chainId)) {
        return blocked(
          'token_unverified',
          `We could not confirm ${asset.symbol} on QIEDEX, so swapping is off right now.`,
        );
      }
    }

    // 2. The quote first (no transaction is built for a swap that is too big).
    const quote = await dex.quote({
      tokenIn: dexToken(from),
      tokenOut: dexToken(to),
      amountIn: input.amountInUnits,
      slippageBps,
    });
    const maxUsd = quote.sizeGuidance?.maxUsdFor3PctImpact ?? null;
    if (priceImpactBps(quote.priceImpactPct) > MAX_PRICE_IMPACT_BPS) {
      return blocked('price_impact', impactMessage(maxUsd), maxUsd);
    }

    // 3. The unsigned transaction to the person's own wallet, and every field of it re-checked.
    const swap = await dex.swap({
      tokenIn: dexToken(from),
      tokenOut: dexToken(to),
      amountIn: input.amountInUnits,
      slippageBps,
      recipient: wallet,
      from: wallet,
      deadline: 600,
      simulate: false,
      approve: 'exact',
    });
    return checkBuild(swap, { ...input, wallet, slippageBps }, from, to, maxUsd);
  } catch (error) {
    if (error instanceof QiedexError) {
      return blocked(
        'dex_unavailable',
        'QIEDEX is not available right now, so swapping is off. Try again in a moment.',
      );
    }
    throw error;
  }
}

function checkBuild(
  swap: SwapBuild,
  input: SwapInput & { wallet: string; slippageBps: number },
  from: ResolvedSwapAsset,
  to: ResolvedSwapAsset,
  maxUsd: number | null,
): SwapPlan {
  const wrong = (why: string): SwapPlan =>
    blocked('unsupported_route', `QIEDEX answered with a swap Tidewire does not accept (${why}).`);
  const router = lower(input.router);
  const nativeIn = from.native;
  const method = nativeIn ? 'swapExactETHForTokens' : 'swapExactTokensForETH';

  if (swap.tradeType !== 'exactIn') return wrong('not an exact-input swap');
  if (swap.tokenIn.isNative !== from.native) return wrong('another input asset');
  if (!from.native && lower(swap.tokenIn.address) !== lower(from.address as string)) {
    return wrong('another input token');
  }
  if (swap.tokenOut.isNative !== to.native) return wrong('another output asset');
  if (!to.native && lower(swap.tokenOut.address) !== lower(to.address as string)) {
    return wrong('another output token');
  }
  if (swap.tokenIn.status !== 'verified' || swap.tokenOut.status !== 'verified') {
    return wrong('a token is not verified');
  }
  if (BigInt(swap.amountIn) !== input.amountInUnits) return wrong('another amount');
  if (swap.method !== method) return wrong('another router method');
  if (swap.router === null || lower(swap.router) !== router) return wrong('another router');
  if (lower(swap.tx.to) !== router) return wrong('the transaction goes to another contract');
  if (swap.tx.chainId !== input.chainId) return wrong('another network');
  if (lower(swap.recipient) !== lower(input.wallet)) {
    return wrong('the result would go to another wallet');
  }
  if (swap.slippageBps !== input.slippageBps) return wrong('another slippage');
  // The balance warning says nothing about the swap itself (the page compares the wallet's own balances and says so in words).
  const otherDanger = swap.warnings.some(
    (w) => w.severity === 'danger' && w.code !== INSUFFICIENT_BALANCE,
  );
  const balanceOnly = swap.warnings.some((w) => w.code === INSUFFICIENT_BALANCE);
  if (otherDanger || (swap.requiresConfirmation && !balanceOnly)) {
    return wrong('QIEDEX raised a danger warning');
  }
  if (priceImpactBps(swap.priceImpactPct) > MAX_PRICE_IMPACT_BPS) {
    return blocked('price_impact', impactMessage(maxUsd), maxUsd);
  }
  void KEEP_GAS_RESERVE; // an info note: the reserve is enforced by the page and by `qieNeededWei`

  // The calldata must be exactly the call that was asked for.
  let minOut: bigint;
  let deadline: bigint;
  try {
    const data = swap.tx.data as `0x${string}`;
    const decoded = decodeFunctionData({ abi: routerAbi, data });
    if (decoded.functionName === 'swapExactETHForTokens') {
      if (!nativeIn) return wrong('the call is not the swap that was asked for');
      const [amountOutMin, path, recipient, dl] = decoded.args;
      const last = path[path.length - 1];
      if (path.length < 2 || last === undefined || lower(last) !== lower(to.address as string)) {
        return wrong('the call buys another token');
      }
      if (lower(recipient) !== lower(input.wallet)) return wrong('the call pays another wallet');
      minOut = amountOutMin;
      deadline = dl;
    } else {
      if (nativeIn) return wrong('the call is not the swap that was asked for');
      const [amountIn, amountOutMin, path, recipient, dl] = decoded.args;
      const first = path[0];
      if (amountIn !== input.amountInUnits) return wrong('the call sells another amount');
      if (
        path.length < 2 ||
        first === undefined ||
        lower(first) !== lower(from.address as string)
      ) {
        return wrong('the call sells another token');
      }
      if (lower(recipient) !== lower(input.wallet)) return wrong('the call pays another wallet');
      minOut = amountOutMin;
      deadline = dl;
    }
  } catch {
    return wrong('the call could not be read');
  }
  const quotedMin = swap.minAmountOut === null ? null : BigInt(swap.minAmountOut);
  if (quotedMin === null || minOut !== quotedMin || minOut <= 0n) {
    return wrong('the minimum received is not the quoted one');
  }
  if (Number(deadline) <= input.nowSeconds) return wrong('the offer has already expired');

  // The value sent: all of the input from QIE, nothing from a token.
  let value: bigint;
  try {
    value = BigInt(swap.tx.value);
  } catch {
    return wrong('the amount of QIE could not be read');
  }
  if (value !== (nativeIn ? input.amountInUnits : 0n))
    return wrong('the transaction sends another amount');

  // From a token: the approval is for exactly the amount, to the router, on the token contract.
  let approval: { tx: SwapTx; spender: string; amountUnits: string } | null = null;
  if (!nativeIn) {
    const a = swap.approval;
    if (a === null) return wrong('no approval information');
    if (a.needed === null) return wrong('it is unknown whether an approval is needed');
    if (a.needed) {
      if (a.tx === null) return wrong('the approval is missing');
      if (lower(a.tx.to) !== lower(from.address as string)) {
        return wrong('the approval goes to another contract');
      }
      if (a.tx.chainId !== input.chainId) return wrong('the approval is for another network');
      let spender: string;
      let amount: bigint;
      try {
        const decoded = decodeFunctionData({
          abi: erc20ApproveAbi,
          data: a.tx.data as `0x${string}`,
        });
        [spender, amount] = decoded.args;
      } catch {
        return wrong('the approval could not be read');
      }
      if (lower(spender) !== router) return wrong('the approval is for another spender');
      if (amount !== input.amountInUnits)
        return wrong('the approval is not for exactly the amount');
      if (BigInt(a.tx.value) !== 0n) return wrong('the approval sends QIE');
      approval = {
        tx: { to: a.tx.to, data: a.tx.data, valueWei: '0', chainId: a.tx.chainId },
        spender: a.spender,
        amountUnits: input.amountInUnits.toString(),
      };
    }
  }

  return {
    available: true,
    from: { id: from.id, symbol: from.symbol, decimals: from.decimals, native: from.native },
    to: { id: to.id, symbol: to.symbol, decimals: to.decimals, native: to.native },
    approval,
    tx: {
      to: swap.tx.to,
      data: swap.tx.data,
      valueWei: value.toString(),
      chainId: swap.tx.chainId,
    },
    amountInUnits: input.amountInUnits.toString(),
    expectedOutUnits: swap.amountOut,
    minOutUnits: minOut.toString(),
    slippageBps: input.slippageBps,
    priceImpactBps: priceImpactBps(swap.priceImpactPct),
    poolFeePct: swap.poolFeePct,
    totalCostPct: swap.totalCostPct,
    qieNeededWei: (value + SWAP_GAS_RESERVE_WEI).toString(),
    deadline: Number(deadline),
    maxUsdFor3PctImpact: maxUsd,
  };
}
