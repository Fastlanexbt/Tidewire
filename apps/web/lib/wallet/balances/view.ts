import type { Entry } from './polling-store';
import { formatAsset, formatQie, totalFigure } from './format';
import type { QiePriceView, TotalFigure } from './format';

/**
 * What a balance screen shows, decided from plain values (no wagmi, no network) so every state can be tested and the Individual and
 * Business screens, which both draw this, cannot drift apart:
 *   disconnected → no wallet connected and none linked: the one place a "Connect a wallet" prompt is allowed
 *   loading      → the first read of a wallet (a skeleton)
 *   error        → the first read failed ("Couldn't load balance. Try again.")
 *   ready        → the two assets and a total (a failed RE-read keeps the last numbers and sets `refreshFailed`)
 */

export interface BalanceSnapshot {
  qieWei: bigint;
  /** The settlement token (QUSDC) in base units; null when this network has no settlement token. */
  tokenUnits: bigint | null;
  tokenDecimals: number;
}

export type WalletSource = 'connected' | 'linked';

export type BalanceView =
  | { kind: 'disconnected' }
  | { kind: 'loading'; address: string | null }
  | { kind: 'error'; address: string }
  | {
      kind: 'ready';
      address: string;
      /** `connected`: the wallet in the chip. `linked`: not connected here, but this is the account's wallet. */
      source: WalletSource;
      qie: { wei: bigint; display: string };
      token: { symbol: string; units: bigint | null; display: string };
      total: TotalFigure;
      refreshFailed: boolean;
      /** Both assets are exactly zero (an empty wallet): the screen says so instead of leaving a blank. */
      empty: boolean;
    };

export interface BuildInput {
  /** The wallet the screen is about: the connected one, else the account's linked one. Null when there is neither. */
  address: string | null;
  source: WalletSource | null;
  /** The wallet connection is still being restored (a reload): not "disconnected" yet. */
  connecting: boolean;
  balances: Entry<BalanceSnapshot> | undefined;
  /** `ready` with null: no reliable price. */
  price: Entry<QiePriceView | null> | undefined;
  tokenSymbol: string;
  tokenDecimals: number;
}

export function buildBalanceView(input: BuildInput): BalanceView {
  if (input.address === null || input.source === null) {
    return input.connecting ? { kind: 'loading', address: null } : { kind: 'disconnected' };
  }
  const entry = input.balances;
  if (!entry || entry.status === 'loading') return { kind: 'loading', address: input.address };
  if (entry.status === 'error') return { kind: 'error', address: input.address };

  const b = entry.value;
  const priceReady = input.price?.status === 'ready' || input.price?.status === 'error';
  const price = input.price?.status === 'ready' ? input.price.value : null;
  let total = totalFigure({
    qieWei: b.qieWei,
    tokenUnits: b.tokenUnits,
    tokenDecimals: b.tokenDecimals,
    price,
  });
  // A price still on its way is not "unavailable": say so, so the figure does not flip from one wording to the other.
  if (total.kind === 'qie' && !priceReady) total = { ...total, note: 'Getting the USD value…' };
  return {
    kind: 'ready',
    address: input.address,
    source: input.source,
    qie: { wei: b.qieWei, display: formatQie(b.qieWei) },
    token: {
      symbol: input.tokenSymbol,
      units: b.tokenUnits,
      display: b.tokenUnits === null ? 'Unavailable' : formatAsset(b.tokenUnits, b.tokenDecimals),
    },
    total,
    refreshFailed: entry.refreshFailed,
    empty: b.qieWei === 0n && (b.tokenUnits ?? 0n) === 0n,
  };
}
