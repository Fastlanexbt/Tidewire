/**
 * THE swap pair list: the one place that says which assets can be swapped and between which. To offer another token later, add
 * it to `SWAP_ASSETS` (with its address per chain) and list its pair in `SWAP_PAIRS`; nothing else in the app names a token.
 *
 * Every pair works in BOTH directions (the swap page has a flip button). A pair is only ever offered when QIEDEX also lists the
 * token on its official verified list and the router is the expected one (see `planSwap`).
 */

export type SwapAssetId = string;

export interface SwapAssetConfig {
  id: SwapAssetId;
  /** What the person reads when no deployment names the token differently. */
  symbol: string;
  decimals: number;
  /**
   * `native`: the chain's own coin (QIE), no approval needed.
   * `settlement`: Tidewire's settlement token (QUSDC); its address comes from the deployment record of the chain.
   * `erc20`: any other token, with its address per chain id in `addresses`.
   */
  kind: 'native' | 'settlement' | 'erc20';
  addresses?: Readonly<Record<number, string>>;
}

export const SWAP_ASSETS: readonly SwapAssetConfig[] = [
  { id: 'QIE', symbol: 'QIE', decimals: 18, kind: 'native' },
  { id: 'QUSDC', symbol: 'QUSDC', decimals: 6, kind: 'settlement' },
];

/** Unordered pairs: each can be swapped from either side. */
export const SWAP_PAIRS: readonly (readonly [SwapAssetId, SwapAssetId])[] = [['QIE', 'QUSDC']];

/**
 * QIE kept back for network fees. A swap from QIE can never spend it; a swap from a token needs it for the approval and the swap.
 * QIEDEX's own balance check covers only the swap value; at about 1.1 gwei an approval and a swap cost well under 0.001 QIE, so
 * this is several times that and a fee spike cannot strand the wallet without gas.
 */
export const SWAP_GAS_RESERVE_WEI = 5_000_000_000_000_000n; // 0.005 QIE

/** The slippage choices offered (basis points), and the default. QIEDEX accepts up to 5000; Tidewire never offers more than 1%. */
export const SLIPPAGE_CHOICES_BPS = [10, 50, 100] as const;
export const DEFAULT_SWAP_SLIPPAGE_BPS = 50;
export const MAX_SWAP_SLIPPAGE_BPS = 100;

export interface ResolvedSwapAsset {
  id: SwapAssetId;
  symbol: string;
  decimals: number;
  native: boolean;
  /** The token contract; null for the native coin. */
  address: string | null;
}

/** What the deployment says about the settlement token (QUSDC). */
export interface SettlementToken {
  address: string;
  symbol: string;
  decimals: number;
}

/** The asset an id names on this chain, or null when it is unknown or has no address here. */
export function resolveSwapAsset(
  id: SwapAssetId,
  context: { chainId: number; settlement: SettlementToken },
): ResolvedSwapAsset | null {
  const config = SWAP_ASSETS.find((a) => a.id === id);
  if (!config) return null;
  if (config.kind === 'native') {
    return { id, symbol: config.symbol, decimals: config.decimals, native: true, address: null };
  }
  if (config.kind === 'settlement') {
    const { address, symbol, decimals } = context.settlement;
    return { id, symbol, decimals, native: false, address };
  }
  const address = config.addresses?.[context.chainId];
  return address
    ? { id, symbol: config.symbol, decimals: config.decimals, native: false, address }
    : null;
}

/** Is swapping `from` for `to` on the list (either order of the pair)? */
export function isSwapPair(from: SwapAssetId, to: SwapAssetId): boolean {
  return (
    from !== to && SWAP_PAIRS.some(([a, b]) => (a === from && b === to) || (a === to && b === from))
  );
}
