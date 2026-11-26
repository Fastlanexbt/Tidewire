import { tidewireRouterAbi } from '@tidewire/chain';
import { batchGasLimit } from '@tidewire/core/oracle';
import { erc20Abi } from 'viem';
import type { Hex, PublicClient, WalletClient } from 'viem';
import type { PayoutChain, PayoutTx } from './payout-flow';
import { erc20ErrorsAbi } from './tx-errors';

/**
 * The viem implementation of `PayoutChain`: reads through the public client, signs through the connected
 * wallet. The simulation uses the router ABI plus the token's custom errors, so a refusal decodes by name
 * (AlreadySettled, EnforcedPause, ERC20InsufficientBalance, ...) instead of arriving as a hex blob.
 */
const SIMULATION_ABI = [...tidewireRouterAbi, ...erc20ErrorsAbi] as const;

export function createPayoutChain(
  publicClient: PublicClient,
  walletClient: WalletClient,
): PayoutChain {
  const hex = (value: string) => value as Hex;
  return {
    tokenBalance: (token, owner) =>
      publicClient.readContract({
        address: hex(token),
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [hex(owner)],
      }),
    nativeBalance: (owner) => publicClient.getBalance({ address: hex(owner) }),
    allowance: (token, owner, spender) =>
      publicClient.readContract({
        address: hex(token),
        abi: erc20Abi,
        functionName: 'allowance',
        args: [hex(owner), hex(spender)],
      }),
    async approve({ token, spender, amount, account }) {
      const { request } = await publicClient.simulateContract({
        address: hex(token),
        abi: erc20Abi,
        functionName: 'approve',
        args: [hex(spender), amount],
        account: hex(account),
      });
      return walletClient.writeContract(request);
    },
    async waitForReceipt(hash) {
      const receipt = await publicClient.waitForTransactionReceipt({ hash: hex(hash) });
      return { ok: receipt.status === 'success' };
    },
    async preparePayout(tx: PayoutTx, account) {
      // pay(ref, token, merchant, amount) and payout(ref, token, recipient, amount) take the same four arguments.
      const base = {
        address: hex(tx.router),
        abi: SIMULATION_ABI,
        args: [hex(tx.ref), hex(tx.token), hex(tx.recipient), tx.amountUnits] as const,
        account: hex(account),
      };
      if (tx.method === 'batch') {
        if (!tx.lines) throw new Error('A batch needs its lines');
        const { request } = await publicClient.simulateContract({
          address: hex(tx.router),
          abi: SIMULATION_ABI,
          functionName: 'batchPayout',
          args: [
            hex(tx.ref),
            hex(tx.token),
            tx.lines.refs.map(hex),
            tx.lines.recipients.map(hex),
            tx.lines.amounts,
          ],
          account: hex(account),
        });
        // An explicit gas limit: see batchGasLimit (a node's estimate for a big batch can exceed its own cap).
        return { ...request, gas: batchGasLimit(tx.lines.refs.length) };
      }
      const { request } =
        tx.method === 'pay'
          ? await publicClient.simulateContract({ ...base, functionName: 'pay' })
          : await publicClient.simulateContract({ ...base, functionName: 'payout' });
      return request;
    },
    async sendPayout(prepared) {
      return walletClient.writeContract(prepared as Parameters<WalletClient['writeContract']>[0]);
    },
  };
}
