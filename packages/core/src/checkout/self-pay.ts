/**
 * A merchant paying their own invoice or link from the wallet that receives it moves money from itself to itself: the
 * only thing that changes is that two network fees are spent, and the payment record looks like a real sale. The
 * checkout therefore refuses it with a plain message. Pure functions: the page and the signing step both use them.
 */

export const OWN_WALLET_MESSAGE =
  'This wallet is the one that receives this payment, so it cannot pay itself. In your wallet, switch to a different account and connect again.';

/** Wallet addresses compare case-insensitively (checksummed or not); a missing address is never "the same". */
export function sameWallet(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

/** True when the connected wallet is the merchant's own receiving wallet for this payment. */
export function payerIsMerchant(
  payer: string | null | undefined,
  merchant: string | null | undefined,
): boolean {
  return sameWallet(payer, merchant);
}
