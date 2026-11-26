import { formatAmount } from '@tidewire/core/money';
import { PayoutFlowError } from './tx-errors';

/**
 * The sender's side of a payout (BLOCKCHAIN_ARCHITECTURE §7, "Checkout tx flow"):
 *   1. pre-flight: enough dollars for amount + fee, and some QIE for the network fee;
 *   2. allowance: if the router may not yet move amount + fee, approve EXACTLY that amount (never unlimited) and
 *      wait for it to be mined;
 *   3. simulate the payout (so a refusal shows as words, before the wallet asks for a signature), then send it;
 *   4. tell the server the Transaction ID (moves the payment to "Confirming on QIE"; the indexer completes it).
 * Every chain call goes through `PayoutChain`, so the order and the amounts are unit-tested with a fake. The viem
 * implementation is in payout-chain.ts.
 */

export interface PayoutTx {
  /**
   * `payout` (the default): the sender pays amount + fee and the recipient gets the amount.
   * `pay`: a customer paying an invoice or link; they pay exactly the amount and the fee comes out of the merchant's side.
   * `batch`: many recipients in ONE batchPayout transaction (`ref` is the batchRef); the sender approves total + fees.
ef is the batchRef); the sender approves total + fees.
   */
  method?: 'pay' | 'payout' | 'batch';
  ref: string;
  router: string;
  token: string;
  /** The recipient (payout) or the merchant (pay). */
  recipient: string;
  amountUnits: bigint;
  /** What the sender approves and holds: amount + fee for a payout, exactly the amount for `pay`. */
  senderPaysUnits: bigint;
  /** For `batch`: the lines, in order (refs, recipients and amounts line up by index). */
  lines?: { refs: string[]; recipients: string[]; amounts: bigint[] };
}

export interface PayoutChain {
  tokenBalance(token: string, owner: string): Promise<bigint>;
  nativeBalance(owner: string): Promise<bigint>;
  allowance(token: string, owner: string, spender: string): Promise<bigint>;
  /** Asks the wallet to sign `approve(spender, amount)`; resolves with the transaction hash. */
  approve(args: {
    token: string;
    spender: string;
    amount: bigint;
    account: string;
  }): Promise<string>;
  /** Resolves when the transaction is mined; `ok: false` when it reverted. */
  waitForReceipt(hash: string): Promise<{ ok: boolean }>;
  /** Simulates `router.payout(...)`; throws (a viem error with the decoded revert) if it would fail. */
  preparePayout(tx: PayoutTx, account: string): Promise<unknown>;
  /** Asks the wallet to sign the prepared payout; resolves with the transaction hash. */
  sendPayout(prepared: unknown): Promise<string>;
}

export type PayoutStep =
  'checking' | 'approving' | 'waiting_for_approval' | 'confirming' | 'sending' | 'reporting';

export interface PayoutFlowInput {
  chain: PayoutChain;
  tx: PayoutTx;
  /** The connected wallet that signs and pays. */
  account: string;
  /** POST /payments/{id}/submitted. */
  report: (txHash: string) => Promise<void>;
  onStep?: (step: PayoutStep) => void;
}

const usd = (units: bigint) => `${formatAmount(units)} USD`;

export async function runPayout(
  input: PayoutFlowInput,
): Promise<{ txHash: string; approved: boolean }> {
  const { chain, tx, account, report } = input;
  const step = input.onStep ?? (() => undefined);

  // 1. Pre-flight. These are the two most common reasons a payment fails, so say so before asking for any signature.
  step('checking');
  const [balance, native] = await Promise.all([
    chain.tokenBalance(tx.token, account),
    chain.nativeBalance(account),
  ]);
  if (balance < tx.senderPaysUnits) {
    throw new PayoutFlowError(
      'insufficient_token',
      tx.method === 'pay'
        ? `This wallet has ${usd(balance)} but this payment needs ${usd(tx.senderPaysUnits)}.`
        : tx.method === 'batch'
          ? `This wallet has ${usd(balance)} but this batch needs ${usd(tx.senderPaysUnits)} (all the payments plus the fees).`
          : `This wallet has ${usd(balance)} but the payment needs ${usd(tx.senderPaysUnits)} (the amount plus the fee).`,
    );
  }
  if (native === 0n) {
    throw new PayoutFlowError(
      'insufficient_native',
      'This wallet has no QIE to pay the network fee. Add a little QIE and try again.',
    );
  }

  // 2. Allowance: approve the exact amount only when the router cannot already move it.
  let approved = false;
  const allowance = await chain.allowance(tx.token, account, tx.router);
  if (allowance < tx.senderPaysUnits) {
    step('approving');
    const approvalHash = await chain.approve({
      token: tx.token,
      spender: tx.router,
      amount: tx.senderPaysUnits,
      account,
    });
    step('waiting_for_approval');
    const receipt = await chain.waitForReceipt(approvalHash);
    if (!receipt.ok) {
      throw new PayoutFlowError(
        'contract',
        'The approval did not go through. Nothing was sent. Try again.',
      );
    }
    approved = true;
  }

  // 3. Simulate, then send. A refusal is decoded into words by friendlyTxError.
  step('confirming');
  const prepared = await chain.preparePayout(tx, account);
  step('sending');
  const txHash = await chain.sendPayout(prepared);

  // 4. Report. The money has moved by now: if the server cannot be told, the person gets the Transaction ID and
  //    must not send again.
  step('reporting');
  try {
    await report(txHash);
  } catch {
    throw new PayoutFlowError(
      'report_failed',
      'The payment was sent, but we could not record it just now. Do not send it again. Reload this page in a moment.',
      txHash,
    );
  }
  return { txHash, approved };
}
