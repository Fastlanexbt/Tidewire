import { decodeFunctionData, getAddress, isAddress, parseAbi } from 'viem';
import { QiedexError, NATIVE_QIE } from './qiedex';
import type { QiedexClient, SwapBuild, VerifiedList } from './qiedex';

/**
 * "Pay with QIE" (QIE_ECOSYSTEM.md §4, HACKATHON_SCOPE §4): a payer who is short of QUSDC but holds enough QIE first buys
 * EXACTLY the shortfall in QUSDC from QIEDEX (an exact-output swap of native QIE, to their own wallet), then pays the
 * invoice with the normal `pay()`. The merchant therefore always receives the invoice amount in QUSDC. This file decides
 * whether the swap may be offered and checks every field of what QIEDEX sends back before the person is asked to sign:
 * the API is a third party, so its transaction is never trusted blindly.
 *
 * The guards, all of which must hold:
 *   - the settlement token is on QIEDEX's official verified list AND is the QUSDC address Tidewire expects (tokens are
 *     identified by address: other tokens also call themselves "QUSDC");
 *   - the route is native QIE → that token, exact output, through the expected router, to the payer's own wallet;
 *   - the transaction's calldata decodes to exactly that call (amount, recipient, path) and sends no more QIE than the
 *     quote's maximum;
 *   - the price impact is at most 3% (QIEDEX's liquidity is thin: about $140 per swap), with no `danger` warning.
 */

/** Above this price impact (basis points) the swap is refused and the person is told to pay in QUSDC. */
export const MAX_PRICE_IMPACT_BPS = 300;
const DEFAULT_SLIPPAGE_BPS = 100;
/** The most Pay with QIE will ever buy in one swap, whatever the quote says (sanity bound: 10,000.00 QUSDC). */
export const MAX_SWAP_OUT_UNITS = 10_000_000_000n;
/**
 * QIE kept back for network fees on top of the swap's maximum: QIEDEX's own balance check covers only the swap value
 * ("KEEP_GAS_RESERVE"), and the payer also pays for the swap, the approval and the payment. At about 1.1 gwei those
 * three cost well under 0.001 QIE; this is several times that, so a fee spike does not strand the payer mid-way.
 */
export const QIE_GAS_RESERVE_WEI = 5_000_000_000_000_000n; // 0.005 QIE
/** QIEDEX's warning code for "the sender's balance is below what the swap needs". */
const INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE';

const routerAbi = parseAbi([
  'function swapETHForExactTokens(uint256 amountOut, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
]);

export type PayWithQieBlock =
  | 'token_unverified' // the settlement token is not the verified QUSDC
  | 'price_impact' // more than 3%: too big for QIEDEX's liquidity right now
  | 'unsupported_route' // QIEDEX answered with something other than the swap Tidewire asked for
  | 'dex_unavailable' // QIEDEX could not be reached or refused
  | 'amount_invalid';

export type PayWithQiePlan =
  | {
      available: true;
      /** The swap, ready for the payer's wallet to sign (native QIE in, so there is no approval step). */
      tx: { to: string; data: string; valueWei: string; chainId: number };
      /** What the payer receives: exactly this much of the settlement token. */
      amountOutUnits: string;
      /** The expected QIE cost, and the most the transaction can spend (the unspent part is refunded). */
      amountInWei: string;
      maxAmountInWei: string;
      /** The QIE the wallet must hold to do the swap: the maximum plus a reserve for network fees. */
      qieNeededWei: string;
      priceImpactBps: number;
      /** The pool fee and impact together, in percent, as QIEDEX reports it. */
      totalCostPct: number;
      deadline: number;
      /** The most the person can buy with QIE right now at 3% impact, in USD (null when QIEDEX did not say). */
      maxUsdFor3PctImpact: number | null;
    }
  | {
      available: false;
      reason: PayWithQieBlock;
      message: string;
      maxUsdFor3PctImpact?: number | null;
    };

const blocked = (
  reason: PayWithQieBlock,
  message: string,
  maxUsdFor3PctImpact?: number | null,
): PayWithQiePlan => ({ available: false, reason, message, maxUsdFor3PctImpact });

const lower = (s: string) => s.toLowerCase();

/** Is `address` on `chainId` on the official verified list? */
export function isVerifiedToken(list: VerifiedList, address: string, chainId: number): boolean {
  return list.tokens.some((t) => t.chainId === chainId && lower(t.address) === lower(address));
}

/** A percent as basis points, rounded; anything that is not a finite non-negative number counts as "too high". */
export function priceImpactBps(pct: number): number {
  return Number.isFinite(pct) && pct >= 0 ? Math.round(pct * 100) : Number.POSITIVE_INFINITY;
}

const impactMessage = (maxUsd: number | null | undefined): string =>
  maxUsd !== null && maxUsd !== undefined && maxUsd > 0
    ? `Pay with QIE works for amounts up to about $${Math.floor(maxUsd)} right now because QIE liquidity is limited. Pay in QUSDC for amounts this size.`
    : 'Pay with QIE works only for small amounts right now because QIE liquidity is limited. Pay in QUSDC for amounts this size.';

export interface PayWithQieInput {
  /** How much of the settlement token the payer is short of, in base units. */
  amountOutUnits: bigint;
  payer: string;
  chainId: number;
  /** The settlement token Tidewire uses on this chain (the QUSDC address from the deployment record). */
  token: { address: string };
  /** The QIEDEX router the swap must go through (QIE_ECOSYSTEM.md §4 on mainnet). */
  router: string;
  slippageBps?: number;
  nowSeconds: number;
}

type Dex = Pick<QiedexClient, 'quote' | 'swap' | 'verifiedTokens'>;

export async function planPayWithQie(dex: Dex, input: PayWithQieInput): Promise<PayWithQiePlan> {
  const out = input.amountOutUnits;
  if (out <= 0n || out > MAX_SWAP_OUT_UNITS) {
    return blocked('amount_invalid', 'That amount cannot be bought with QIE here. Pay in QUSDC.');
  }
  if (!isAddress(input.payer, { strict: false })) {
    return blocked('amount_invalid', 'The wallet address is not valid.');
  }
  const payer = getAddress(input.payer);
  const slippageBps = input.slippageBps ?? DEFAULT_SLIPPAGE_BPS;

  try {
    // 1. The token guard: the official verified list AND the QUSDC address we expect.
    const verified = await dex.verifiedTokens();
    if (!isVerifiedToken(verified, input.token.address, input.chainId)) {
      return blocked(
        'token_unverified',
        'We could not confirm QUSDC on QIEDEX, so Pay with QIE is off. Pay in QUSDC.',
      );
    }

    // 2. The quote first (no transaction is built for a swap that is too big).
    const quote = await dex.quote({
      tokenIn: NATIVE_QIE,
      tokenOut: input.token.address,
      amountOut: out,
      slippageBps,
    });
    const maxUsd = quote.sizeGuidance?.maxUsdFor3PctImpact ?? null;
    if (priceImpactBps(quote.priceImpactPct) > MAX_PRICE_IMPACT_BPS) {
      return blocked('price_impact', impactMessage(maxUsd), maxUsd);
    }

    // 3. The unsigned transaction, to the payer's own wallet, and every field of it re-checked.
    const swap = await dex.swap({
      tokenIn: NATIVE_QIE,
      tokenOut: input.token.address,
      amountOut: out,
      slippageBps,
      recipient: payer,
      from: payer,
      deadline: 600,
      simulate: false,
    });
    return checkBuild(swap, { ...input, payer }, maxUsd);
  } catch (error) {
    if (error instanceof QiedexError) {
      return blocked(
        'dex_unavailable',
        'QIEDEX is not available right now, so Pay with QIE is off. Pay in QUSDC.',
      );
    }
    throw error;
  }
}

/** The swap as QIEDEX built it, against what was asked. Anything off refuses the whole offer. */
function checkBuild(
  swap: SwapBuild,
  input: PayWithQieInput & { payer: string },
  maxUsd: number | null,
): PayWithQiePlan {
  const wrong = (why: string): PayWithQiePlan =>
    blocked(
      'unsupported_route',
      `QIEDEX answered with a swap Tidewire does not accept (${why}). Pay in QUSDC.`,
    );
  const router = lower(input.router);

  if (swap.tradeType !== 'exactOut') return wrong('not an exact-output swap');
  if (!swap.tokenIn.isNative) return wrong('the input is not native QIE');
  if (lower(swap.tokenOut.address) !== lower(input.token.address))
    return wrong('another output token');
  if (swap.tokenOut.status !== 'verified') return wrong('the token is not verified');
  if (BigInt(swap.amountOut) !== input.amountOutUnits) return wrong('another amount');
  if (swap.method !== 'swapETHForExactTokens') return wrong('another router method');
  if (swap.router === null || lower(swap.router) !== router) return wrong('another router');
  if (lower(swap.tx.to) !== router) return wrong('the transaction goes to another contract');
  if (swap.tx.chainId !== input.chainId) return wrong('another network');
  if (lower(swap.recipient) !== lower(input.payer))
    return wrong('the tokens would go to another wallet');
  if (swap.approval !== null && swap.approval.needed) return wrong('an approval is required');
  // QIEDEX raises INSUFFICIENT_BALANCE (severity danger, requiresConfirmation true) when the SENDER cannot afford the
  // swap. That says nothing about the swap itself: the checkout compares the payer's own QIE balance with what the
  // swap needs and says so in words (and offers no swap button), so it is not a reason to refuse the quote. Any
  // other danger warning, or a confirmation request for any other reason, still refuses the whole offer.
  const balanceOnly = swap.warnings.some((w) => w.code === INSUFFICIENT_BALANCE);
  const otherDanger = swap.warnings.some(
    (w) => w.severity === 'danger' && w.code !== INSUFFICIENT_BALANCE,
  );
  if (otherDanger || (swap.requiresConfirmation && !balanceOnly)) {
    return wrong('QIEDEX raised a danger warning');
  }
  if (priceImpactBps(swap.priceImpactPct) > MAX_PRICE_IMPACT_BPS) {
    return blocked('price_impact', impactMessage(maxUsd), maxUsd);
  }

  // The calldata must be exactly the call that was asked for, and the value must not exceed the quote's maximum.
  let args: readonly [bigint, readonly `0x${string}`[], `0x${string}`, bigint];
  try {
    const decoded = decodeFunctionData({ abi: routerAbi, data: swap.tx.data as `0x${string}` });
    if (decoded.functionName !== 'swapETHForExactTokens') return wrong('the call is not a swap');
    args = decoded.args;
  } catch {
    return wrong('the call could not be read');
  }
  const [amountOut, path, to, deadline] = args;
  if (amountOut !== input.amountOutUnits) return wrong('the call buys another amount');
  if (lower(to) !== lower(input.payer)) return wrong('the call pays another wallet');
  const last = path[path.length - 1];
  if (path.length < 2 || last === undefined || lower(last) !== lower(input.token.address)) {
    return wrong('the call buys another token');
  }
  if (Number(deadline) <= input.nowSeconds) return wrong('the offer has already expired');

  let value: bigint;
  try {
    value = BigInt(swap.tx.value);
  } catch {
    return wrong('the amount of QIE could not be read');
  }
  const expected = BigInt(swap.amountIn);
  const max = swap.maxAmountIn === null ? null : BigInt(swap.maxAmountIn);
  if (max === null) return wrong('no maximum cost');
  if (value > max) return wrong('the transaction would spend more QIE than the quoted maximum');
  if (value < expected) return wrong('the transaction would send too little QIE');

  return {
    available: true,
    tx: {
      to: swap.tx.to,
      data: swap.tx.data,
      valueWei: value.toString(),
      chainId: swap.tx.chainId,
    },
    amountOutUnits: swap.amountOut,
    amountInWei: expected.toString(),
    maxAmountInWei: max.toString(),
    qieNeededWei: (max + QIE_GAS_RESERVE_WEI).toString(),
    priceImpactBps: priceImpactBps(swap.priceImpactPct),
    totalCostPct: swap.totalCostPct,
    deadline: Number(deadline),
    maxUsdFor3PctImpact: maxUsd,
  };
}
