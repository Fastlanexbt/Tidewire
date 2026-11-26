/**
 * Plain-language messages for everything that can go wrong between "Send" and a confirmed transaction
 * (BLOCKCHAIN_ARCHITECTURE §7). The UI never shows a hex blob, a stack trace or the word "revert": a rejection in
 * the wallet is calm and says nothing was sent, a contract error says what it means, and anything unknown is
 * generic. Pure functions, unit-tested with fake errors shaped like viem's.
 */

/** Errors of the settlement token (OpenZeppelin ERC-20) that surface through the router's transfer. */
export const erc20ErrorsAbi = [
  {
    type: 'error',
    name: 'ERC20InsufficientAllowance',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'allowance', type: 'uint256' },
      { name: 'needed', type: 'uint256' },
    ],
  },
  {
    type: 'error',
    name: 'ERC20InsufficientBalance',
    inputs: [
      { name: 'sender', type: 'address' },
      { name: 'balance', type: 'uint256' },
      { name: 'needed', type: 'uint256' },
    ],
  },
] as const;

export type PayoutFailureKind =
  | 'rejected'
  | 'insufficient_token'
  | 'insufficient_native'
  | 'wrong_network'
  | 'already_settled'
  | 'paused'
  | 'contract'
  | 'wallet_busy'
  | 'report_failed'
  | 'unknown';

/** A failure the payout flow raises itself, with the words to show. */
export class PayoutFlowError extends Error {
  constructor(
    readonly kind: PayoutFailureKind,
    message: string,
    /** Set when the transaction WAS sent but the server could not be told (the person must not send again). */
    readonly txHash?: string,
  ) {
    super(message);
    this.name = 'PayoutFlowError';
  }
}

export interface FriendlyError {
  kind: PayoutFailureKind;
  message: string;
  /** True when the person should not retry blindly: money may already have moved. */
  txHash?: string;
}

interface ErrorLike {
  name?: string;
  message?: string;
  code?: unknown;
  shortMessage?: string;
  cause?: unknown;
  data?: { errorName?: string };
}

/** The error and every `cause` below it (viem wraps the wallet's own error several levels deep). */
function chainOf(error: unknown): ErrorLike[] {
  const out: ErrorLike[] = [];
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && out.length < 8) {
    out.push(current as ErrorLike);
    current = (current as ErrorLike).cause;
  }
  return out;
}

const REJECTION =
  /user rejected|user denied|rejected the request|request rejected|denied transaction/i;

const CONTRACT_MESSAGES: Record<string, FriendlyError> = {
  AlreadySettled: {
    kind: 'already_settled',
    message: 'This payment was already sent. Check your payments list before sending again.',
  },
  TokenNotAllowed: { kind: 'contract', message: 'This currency cannot be paid through Tidewire.' },
  EnforcedPause: {
    kind: 'paused',
    message: 'Payments are paused for maintenance. Nothing was sent. Try again later.',
  },
  ERC20InsufficientAllowance: {
    kind: 'contract',
    message: 'Your wallet did not allow enough for this payment. Nothing was sent. Try again.',
  },
  ERC20InsufficientBalance: {
    kind: 'insufficient_token',
    message: 'Your wallet does not have enough dollars for this payment (amount plus fee).',
  },
  ZeroAmount: { kind: 'contract', message: 'This payment is not valid. Create it again.' },
  ZeroAddress: { kind: 'contract', message: 'This payment is not valid. Create it again.' },
  ZeroRef: { kind: 'contract', message: 'This payment is not valid. Create it again.' },
};

export function friendlyTxError(error: unknown): FriendlyError {
  if (error instanceof PayoutFlowError) {
    return { kind: error.kind, message: error.message, txHash: error.txHash };
  }
  const chain = chainOf(error);

  // A rejection in the wallet is not an error: calm words, nothing was sent.
  if (
    chain.some(
      (e) =>
        e.code === 4001 ||
        e.code === 'ACTION_REJECTED' ||
        e.name === 'UserRejectedRequestError' ||
        REJECTION.test(e.message ?? ''),
    )
  ) {
    return {
      kind: 'rejected',
      message: 'You cancelled the request in your wallet. Nothing was sent.',
    };
  }
  if (chain.some((e) => e.code === -32002)) {
    return {
      kind: 'wallet_busy',
      message: 'Your wallet already has a request open. Open it and approve or reject it.',
    };
  }

  // A decoded custom error from the router or the token.
  for (const e of chain) {
    const name = e.data?.errorName;
    if (name && CONTRACT_MESSAGES[name]) return CONTRACT_MESSAGES[name];
  }
  if (chain.some((e) => e.name === 'ContractFunctionRevertedError')) {
    return {
      kind: 'contract',
      message: 'The network refused this payment. Nothing was sent.',
    };
  }

  if (
    chain.some(
      (e) => e.name === 'InsufficientFundsError' || /insufficient funds/i.test(e.message ?? ''),
    )
  ) {
    return {
      kind: 'insufficient_native',
      message:
        'Your wallet does not have enough QIE to pay the network fee. Add a little QIE and try again.',
    };
  }
  return { kind: 'unknown', message: 'Something went wrong with your wallet. Try again.' };
}
