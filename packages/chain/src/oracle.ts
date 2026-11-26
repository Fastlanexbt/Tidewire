import { parseAbi } from 'viem';
import type { Hex } from 'viem';

/**
 * The QIE price feed (QIE_ECOSYSTEM.md §6). Read-only probe of 26 Nov 2026 on QIE Mainnet (chain 1990) confirmed:
 *   - the contract at this address answers `decimals()` = 8, `description()` = "QIE / USDT", `version()` = 1,
 *     `latestRoundData()` and `getRoundData(uint80)` (a Chainlink `AggregatorV3Interface`-shaped feed; it does NOT
 *     implement `latestAnswer()`, `latestRound()` or `latestTimestamp()`), and `owner()`;
 *   - one round was 0.16169888 USDT per QIE (answer 16169888), roughly in line with QIEDEX's WQIE price (0.1588).
 * The feed quotes QIE in USDT, which Tidewire reads as US dollars; the cross-check against QIEDEX guards the peg.
 * There is no feed on the local chain.
 */
export const QIE_PRICE_FEED_ADDRESSES: Readonly<Record<number, Hex>> = {
  1990: '0x3Bc617cF3A4Bb77003e4c556B87b13D556903D17',
};

/** The part of the aggregator interface Tidewire uses. */
export const priceFeedAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function description() view returns (string)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);

export const priceFeedAddress = (chainId: number): Hex | undefined =>
  QIE_PRICE_FEED_ADDRESSES[chainId];
