import { mulBps } from '../money';

/**
 * Fee quote for a payment (PAYMENT_ENGINE.md §2). The on-chain fee is the truth once settled; this is the
 * quote shown before signing.
 *   IN  (invoice / link): fee comes out of what the merchant receives:  net = amount − fee.
 *   OUT (payout / transfer): the fee is charged on top to the sender:   net = amount + fee.
 */
export function quoteFee(direction: 'IN' | 'OUT', amountUnits: bigint, feeBps: number) {
  const feeUnits = mulBps(amountUnits, feeBps);
  const netUnits = direction === 'IN' ? amountUnits - feeUnits : amountUnits + feeUnits;
  return { feeUnits, netUnits };
}
