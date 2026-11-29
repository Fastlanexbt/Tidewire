import { mulBps } from './money';

/**
 * The largest amount a wallet holding `balance` can send when the fee is `feeBps` and is charged ON TOP of the amount (a payout):
 * the biggest `a` with `a + floor(a × feeBps ÷ 10,000) <= balance`. With a 0% fee that is the whole balance. Whole base units
 * only, using the router's own rounding (`mulBps`), so the Max button never offers an amount the router would refuse.
 */
export function maxSendableUnits(balance: bigint, feeBps: number): bigint {
  if (balance <= 0n) return 0n;
  let amount = (balance * 10_000n) / (10_000n + BigInt(feeBps));
  // The division rounds down, and the floor on the fee can leave room for a unit or two more.
  while (amount + 1n + mulBps(amount + 1n, feeBps) <= balance) amount += 1n;
  while (amount > 0n && amount + mulBps(amount, feeBps) > balance) amount -= 1n;
  return amount;
}
