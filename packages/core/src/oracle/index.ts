/**
 * The network-fee estimate in US dollars (QIE_ECOSYSTEM.md §6, BLOCKCHAIN_ARCHITECTURE §7). DISPLAY ONLY: this never
 * touches a payment amount, a fee charged by Tidewire or the ledger. The QIE price feed (a Chainlink-style
 * aggregator on mainnet, confirmed 26 Nov 2026: `decimals()` = 8, "QIE / USDT", `latestRoundData()`) is read by the web
 * app; THIS file only decides whether the reading may be shown and turns it into dollars, so every rule is a pure,
 * unit-tested function with no network in it.
 *
 * SOURCE ORDER (founder decision, 26 Nov 2026): (a) the QIE Oracle when it is fresh (and, when QIEDEX can also be read, within 5%
 * of it); (b) otherwise the QIEDEX `/tokens` price of WQIE, labelled "price from QIEDEX"; (c) hidden only when neither can be
 * read, or when both are fresh and disagree by more than 5%. Nothing is ever guessed.
 */

/** A feed reading older than this is not shown (the founder's rule). */
export const ORACLE_MAX_AGE_SECONDS = 60 * 60;
/** The feed and the QIEDEX price may differ by at most this much (basis points) before the estimate hides. */
export const ORACLE_MAX_DEVIATION_BPS = 500;

export interface FeedReading {
  roundId: bigint;
  /** The price of one QIE in the feed's quote currency, as an integer with `decimals` decimals. */
  answer: bigint;
  decimals: number;
  /** Unix seconds of the feed's last update. */
  updatedAt: number;
}

export type EstimateUnavailable =
  | 'no_feed' // no price feed exists on this network
  | 'unavailable' // neither the oracle (unreadable, or stale) nor QIEDEX could be read
  | 'mismatch'; // the oracle is fresh and QIEDEX is readable, and they disagree by more than 5%

export type QiePrice =
  | {
      available: true;
      /** USD per 1 QIE, scaled by 10^decimals (the feed's own scale). */
      answer: bigint;
      decimals: number;
      /** Where the price came from: the QIE Oracle, or (the oracle being stale or unreadable) QIEDEX. */
      source: 'oracle' | 'qiedex';
      /** Seconds since the oracle's last update (0 for QIEDEX, whose price is live). */
      ageSeconds: number;
      /** How far the oracle and QIEDEX were apart (0 when only one was available). */
      deviationBps: number;
    }
  | { available: false; reason: EstimateUnavailable };

/** A positive price as a decimal scaled by 10^decimals, from a JSON number or decimal string (the cross-check only). */
export function scalePrice(
  value: number | string | null | undefined,
  decimals: number,
): bigint | null {
  if (value === null || value === undefined) return null;
  const text = typeof value === 'number' ? value.toFixed(decimals) : value.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const fraction = (match[2] ?? '').slice(0, decimals).padEnd(decimals, '0');
  const scaled = BigInt(`${match[1]}${fraction}`);
  return scaled > 0n ? scaled : null;
}

/** Is this reading a usable, FRESH oracle price? (Returns the age, or null.) */
function freshAge(feed: FeedReading | null, nowSeconds: number): number | null {
  if (feed === null) return null;
  if (feed.answer <= 0n || feed.decimals < 0 || feed.decimals > 18 || feed.updatedAt <= 0)
    return null;
  const age = nowSeconds - feed.updatedAt;
  // A feed "updated in the future" is as untrustworthy as a stale one.
  if (age > ORACLE_MAX_AGE_SECONDS || age < -60) return null;
  return age < 0 ? 0 : age;
}

/**
 * Which price may the estimate use? `dexUsd` is QIEDEX's USD price of QIE (WQIE) as a number or decimal string;
 * `nowSeconds` is the current Unix time (a stale feed is stale in real time, whatever the chain's clock says).
 *   - oracle fresh, QIEDEX readable:   within 5% → the oracle; further apart → HIDDEN (`mismatch`, both are fresh)
 *   - oracle fresh, QIEDEX unreadable: the oracle
 *   - oracle stale or unreadable:      QIEDEX if readable (source "qiedex"), else HIDDEN (`unavailable`)
 */
export function decideQiePrice(input: {
  feed: FeedReading | null;
  dexUsd: number | string | null;
  nowSeconds: number;
}): QiePrice {
  const age = freshAge(input.feed, input.nowSeconds);
  const feed = input.feed;
  if (age !== null && feed !== null) {
    const dex = scalePrice(input.dexUsd, feed.decimals);
    if (dex === null) {
      return {
        available: true,
        source: 'oracle',
        answer: feed.answer,
        decimals: feed.decimals,
        ageSeconds: age,
        deviationBps: 0,
      };
    }
    const diff = feed.answer > dex ? feed.answer - dex : dex - feed.answer;
    const deviationBps = Number((diff * 10_000n) / dex);
    if (deviationBps > ORACLE_MAX_DEVIATION_BPS) return { available: false, reason: 'mismatch' };
    return {
      available: true,
      source: 'oracle',
      answer: feed.answer,
      decimals: feed.decimals,
      ageSeconds: age,
      deviationBps,
    };
  }
  const dexOnly = scalePrice(input.dexUsd, QIEDEX_PRICE_DECIMALS);
  if (dexOnly === null) return { available: false, reason: 'unavailable' };
  return {
    available: true,
    source: 'qiedex',
    answer: dexOnly,
    decimals: QIEDEX_PRICE_DECIMALS,
    ageSeconds: 0,
    deviationBps: 0,
  };
}

/** QIEDEX prices are scaled to the feed's 8 decimals so both sources use the same arithmetic. */
export const QIEDEX_PRICE_DECIMALS = 8;
/** Gas units for the transactions Tidewire asks a wallet to sign (measured on the local node, PROGRESS_LOG M1; rounded up). */
export const GAS_UNITS = {
  /** ERC-20 approve(): 46,000 to 50,000. */
  approve: 50_000n,
  /** TidewireRouter.payout(): about 97,000. */
  payout: 100_000n,
  /** TidewireRouter.pay(): about 123,000. */
  pay: 125_000n,
  /** batchPayout(n) ≈ 70,000 + 55,000 × n (new recipients, the worst case): 200 lines measured at 11.0M. */
  batchBase: 70_000n,
  batchPerLine: 55_000n,
} as const;

export type FeeAction = 'payout' | 'pay' | 'batch';

/**
 * The gas LIMIT to send a `batchPayout` with: the measured cost (`batchBase + batchPerLine × n`, the new-recipient worst case)
 * plus 25%. Set explicitly because a node's eth_estimateGas can over-estimate a big batch beyond its own per-transaction
 * cap (Hardhat answered 33M for a 200-line batch that uses 11M, over its 16.8M cap); unused gas is refunded.
 */
export const batchGasLimit = (lines: number): bigint =>
  ((GAS_UNITS.batchBase + GAS_UNITS.batchPerLine * BigInt(Math.max(1, lines))) * 125n) / 100n;

/** Gas units for an action: the approval (when one is needed) plus the call itself. */
export function gasUnitsFor(action: FeeAction, lines = 1, includeApproval = true): bigint {
  const call =
    action === 'payout'
      ? GAS_UNITS.payout
      : action === 'pay'
        ? GAS_UNITS.pay
        : GAS_UNITS.batchBase + GAS_UNITS.batchPerLine * BigInt(Math.max(1, lines));
  return call + (includeApproval ? GAS_UNITS.approve : 0n);
}

export interface FeeEstimate {
  /** The fee in USD with 6 decimals (the same scale as QUSDC), rounded UP so it is never understated. */
  usdUnits: bigint;
  /** "about 0.01 USD", or "less than 0.01 USD" for a tiny fee. */
  display: string;
}

/** gasUnits × gasPrice (wei) × QIE price (USD) → USD with 6 decimals, rounded up. */
export function estimateFeeUsd(input: {
  gasUnits: bigint;
  gasPriceWei: bigint;
  price: Extract<QiePrice, { available: true }>;
}): FeeEstimate {
  const wei = input.gasUnits * input.gasPriceWei;
  // wei / 1e18 = QIE; × answer / 10^decimals = USD; × 1e6 = USD units. Rounded up.
  const divisor = 10n ** BigInt(18 + input.price.decimals - 6);
  const usdUnits = (wei * input.price.answer + divisor - 1n) / divisor;
  const cent = 10_000n; // 0.01 USD in 6-decimal units
  if (usdUnits < cent) return { usdUnits, display: 'less than 0.01 USD' };
  const cents = (usdUnits + cent / 2n) / cent; // nearest cent
  const whole = cents / 100n;
  const frac = (cents % 100n).toString().padStart(2, '0');
  return { usdUnits, display: `about ${whole}.${frac} USD` };
}
