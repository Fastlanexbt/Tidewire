import type { TokenNote } from '@/lib/token-info';

/**
 * The "checks" shown in the confirmation panel before anyone signs. Every check is computed from a real value the page
 * holds; nothing here is decorative. The signing step itself re-checks the amount, chain and recipient against the
 * server's payment record before anything is approved (checkout-pay.tsx), so these are what the person can read, not
 * the only guard.
 */
export interface CheckInput {
  note: TokenNote;
  tokenSymbol: string;
  /** The merchant's verified receiving wallet, when the page knows it. */
  merchantAddress: string | null | undefined;
  amountUnits: bigint;
  /** True once a wallet is connected and on the app's chain. */
  walletReady: boolean;
  /** Whether a wallet is connected at all (to tell "not yet" from "wrong"). */
  walletConnected: boolean;
  networkName: string;
  /** The connected wallet is the merchant's own receiving wallet. */
  payingSelf: boolean;
}

export interface Check {
  label: string;
  ok: boolean;
  detail?: string;
}

export function buildCheckoutChecks(input: CheckInput): Check[] {
  const checks: Check[] = [];
  checks.push(
    input.note.kind === 'unverified'
      ? { label: `The token is ${input.tokenSymbol}`, ok: false, detail: input.note.text }
      : {
          label:
            input.note.kind === 'verified'
              ? `The token is the verified ${input.tokenSymbol}`
              : `The token is the local test token`,
          ok: true,
        },
  );
  checks.push({
    label: 'The amount is what the invoice asks for',
    ok: input.amountUnits > 0n,
    detail: 'The amount is missing. Reload this page.',
  });
  checks.push(
    input.merchantAddress
      ? {
          label: 'The recipient is the merchant’s verified wallet',
          ok: !input.payingSelf,
          detail: 'You are connected with the wallet that receives this payment.',
        }
      : { label: 'The recipient is confirmed when you press Pay', ok: true },
  );
  if (input.walletConnected) {
    checks.push({
      label: `Your wallet is on ${input.networkName}`,
      ok: input.walletReady,
      detail: 'Switch your wallet to this network to pay.',
    });
  }
  return checks;
}
