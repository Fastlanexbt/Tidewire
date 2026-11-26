import { describe, expect, it } from 'vitest';
import { runPayout } from '@/lib/wallet/payout-flow';
import type { PayoutChain, PayoutStep, PayoutTx } from '@/lib/wallet/payout-flow';
import { friendlyTxError, PayoutFlowError } from '@/lib/wallet/tx-errors';

/** The sender's transaction flow with a fake chain: order of calls, exact amounts, and every failure's words. */

const TX: PayoutTx = {
  ref: `0x${'11'.repeat(32)}`,
  router: '0xRouter',
  token: '0xToken',
  recipient: '0xRecipient',
  amountUnits: 10_000_000n,
  senderPaysUnits: 10_025_000n,
};
const ACCOUNT = '0xSender';

interface Overrides {
  balance?: bigint;
  native?: bigint;
  allowance?: bigint;
  approveFails?: unknown;
  approvalReverts?: boolean;
  prepareFails?: unknown;
  sendFails?: unknown;
}

function fakeChain(over: Overrides = {}) {
  const calls: string[] = [];
  const approvals: bigint[] = [];
  const chain: PayoutChain = {
    async tokenBalance() {
      calls.push('balance');
      return over.balance ?? 100_000_000n;
    },
    async nativeBalance() {
      calls.push('native');
      return over.native ?? 1n;
    },
    async allowance() {
      calls.push('allowance');
      return over.allowance ?? 0n;
    },
    async approve({ amount }) {
      calls.push('approve');
      approvals.push(amount);
      if (over.approveFails) throw over.approveFails;
      return '0xapprovehash';
    },
    async waitForReceipt() {
      calls.push('wait');
      return { ok: !over.approvalReverts };
    },
    async preparePayout() {
      calls.push('simulate');
      if (over.prepareFails) throw over.prepareFails;
      return { prepared: true };
    },
    async sendPayout() {
      calls.push('send');
      if (over.sendFails) throw over.sendFails;
      return `0x${'ab'.repeat(32)}`;
    },
  };
  return { chain, calls, approvals };
}

async function run(over: Overrides = {}, reportFails = false) {
  const f = fakeChain(over);
  const reported: string[] = [];
  const steps: PayoutStep[] = [];
  const result = await runPayout({
    chain: f.chain,
    tx: TX,
    account: ACCOUNT,
    report: async (hash) => {
      f.calls.push('report');
      if (reportFails) throw new Error('network down');
      reported.push(hash);
    },
    onStep: (s) => steps.push(s),
  });
  return { ...f, result, reported, steps };
}

describe('runPayout with method "pay" (a customer paying an invoice or link)', () => {
  const PAY: PayoutTx = { ...TX, method: 'pay', senderPaysUnits: TX.amountUnits };

  it('approves EXACTLY the amount (the fee is the merchant’s, not added on top) and never mentions a fee on a shortfall', async () => {
    const f = fakeChain();
    await runPayout({ chain: f.chain, tx: PAY, account: ACCOUNT, report: async () => undefined });
    expect(f.approvals).toEqual([10_000_000n]);

    const poor = fakeChain({ balance: 9_999_999n });
    await expect(
      runPayout({ chain: poor.chain, tx: PAY, account: ACCOUNT, report: async () => undefined }),
    ).rejects.toMatchObject({
      kind: 'insufficient_token',
      message: 'This wallet has 9.999999 USD but this payment needs 10.00 USD.',
    });
    expect(poor.calls).not.toContain('approve');
  });
});

describe('runPayout: the order of a payment', () => {
  it('checks balances, approves EXACTLY amount + fee, waits, simulates, sends, then reports the hash', async () => {
    const r = await run();
    expect(r.calls).toEqual([
      'balance',
      'native',
      'allowance',
      'approve',
      'wait',
      'simulate',
      'send',
      'report',
    ]);
    expect(r.approvals).toEqual([10_025_000n]); // exact: never unlimited
    expect(r.reported).toEqual([`0x${'ab'.repeat(32)}`]);
    expect(r.result).toEqual({ txHash: `0x${'ab'.repeat(32)}`, approved: true });
    expect(r.steps).toEqual([
      'checking',
      'approving',
      'waiting_for_approval',
      'confirming',
      'sending',
      'reporting',
    ]);
  });

  it('skips the approval when the router may already move amount + fee', async () => {
    const r = await run({ allowance: 10_025_000n });
    expect(r.calls).not.toContain('approve');
    expect(r.result.approved).toBe(false);
    expect(r.calls.indexOf('simulate')).toBeLessThan(r.calls.indexOf('send'));
  });

  it('approves again when the allowance is a unit short', async () => {
    const r = await run({ allowance: 10_024_999n });
    expect(r.approvals).toEqual([10_025_000n]);
  });
});

describe('runPayout: it stops before asking for a signature when it can', () => {
  it('not enough dollars: says how much is needed and signs nothing', async () => {
    const f = fakeChain({ balance: 5_000_000n });
    await expect(
      runPayout({ chain: f.chain, tx: TX, account: ACCOUNT, report: async () => undefined }),
    ).rejects.toMatchObject({
      kind: 'insufficient_token',
      message: expect.stringContaining('5.00 USD'),
    });
    expect(f.calls).not.toContain('approve');
    expect(f.calls).not.toContain('send');
  });

  it('no QIE for the network fee: says so and signs nothing', async () => {
    const f = fakeChain({ native: 0n });
    await expect(
      runPayout({ chain: f.chain, tx: TX, account: ACCOUNT, report: async () => undefined }),
    ).rejects.toMatchObject({ kind: 'insufficient_native' });
    expect(f.calls).toEqual(['balance', 'native']);
  });

  it('an approval that reverts stops the payment', async () => {
    await expect(run({ approvalReverts: true })).rejects.toMatchObject({ kind: 'contract' });
  });

  it('the simulation runs BEFORE the wallet is asked to send, so a refusal never costs a signature', async () => {
    const f = fakeChain({ allowance: 99_000_000n, prepareFails: new Error('revert') });
    await expect(
      runPayout({ chain: f.chain, tx: TX, account: ACCOUNT, report: async () => undefined }),
    ).rejects.toThrow();
    expect(f.calls).toContain('simulate');
    expect(f.calls).not.toContain('send');
  });
});

describe('runPayout: the money moved but the server could not be told', () => {
  it('keeps the Transaction ID and tells the person not to send again', async () => {
    let caught: unknown;
    try {
      await run({}, true);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(PayoutFlowError);
    expect(caught).toMatchObject({ kind: 'report_failed', txHash: `0x${'ab'.repeat(32)}` });
    expect(friendlyTxError(caught)).toMatchObject({
      kind: 'report_failed',
      txHash: `0x${'ab'.repeat(32)}`,
      message: expect.stringMatching(/Do not send it again/),
    });
  });
});

describe('friendlyTxError', () => {
  it('a rejection in the wallet is calm and says nothing was sent (4001, nested, or by message)', () => {
    const calm = 'You cancelled the request in your wallet. Nothing was sent.';
    expect(friendlyTxError({ code: 4001 })).toEqual({ kind: 'rejected', message: calm });
    expect(
      friendlyTxError({
        name: 'ContractFunctionExecutionError',
        cause: { name: 'UserRejectedRequestError', cause: { code: 4001 } },
      }).kind,
    ).toBe('rejected');
    expect(
      friendlyTxError(new Error('MetaMask Tx Signature: User denied transaction signature.')).kind,
    ).toBe('rejected');
    expect(friendlyTxError({ code: 'ACTION_REJECTED' }).kind).toBe('rejected');
  });

  it('decodes the router and token errors by name into plain sentences', () => {
    const revert = (errorName: string) => ({
      name: 'ContractFunctionExecutionError',
      cause: { name: 'ContractFunctionRevertedError', data: { errorName } },
    });
    expect(friendlyTxError(revert('AlreadySettled'))).toMatchObject({
      kind: 'already_settled',
      message: expect.stringMatching(/already sent/),
    });
    expect(friendlyTxError(revert('EnforcedPause')).message).toMatch(/paused/);
    expect(friendlyTxError(revert('TokenNotAllowed')).message).toMatch(/cannot be paid/);
    expect(friendlyTxError(revert('ERC20InsufficientAllowance')).message).toMatch(/allow enough/);
    expect(friendlyTxError(revert('ERC20InsufficientBalance')).kind).toBe('insufficient_token');
    expect(friendlyTxError(revert('SomethingNew')).message).toMatch(/Nothing was sent/);
  });

  it('an unknown revert, not enough QIE, a busy wallet and plain noise each get their own words', () => {
    expect(friendlyTxError({ name: 'ContractFunctionRevertedError' }).kind).toBe('contract');
    expect(friendlyTxError({ name: 'InsufficientFundsError' }).kind).toBe('insufficient_native');
    expect(friendlyTxError(new Error('insufficient funds for gas * price + value')).kind).toBe(
      'insufficient_native',
    );
    expect(friendlyTxError({ code: -32002 }).kind).toBe('wallet_busy');
    expect(friendlyTxError(new Error('boom')).message).toBe(
      'Something went wrong with your wallet. Try again.',
    );
    expect(friendlyTxError(undefined).kind).toBe('unknown');
  });

  it('never shows jargon or raw data in what the person reads', () => {
    const all = [
      friendlyTxError({ code: 4001 }),
      friendlyTxError({
        cause: { name: 'ContractFunctionRevertedError', data: { errorName: 'EnforcedPause' } },
      }),
      friendlyTxError({ name: 'InsufficientFundsError' }),
      friendlyTxError(new Error('0xdeadbeef revert nonce too low gas')),
    ];
    for (const e of all) expect(e.message).not.toMatch(/\b(gas|wei|nonce|revert|0x[0-9a-f]+)\b/i);
  });
});
