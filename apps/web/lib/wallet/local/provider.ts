import { createWalletClient, custom, getAddress, hexToBigInt, isAddress, toHex } from 'viem';
import type { Chain, Hex, LocalAccount, TypedDataDefinition } from 'viem';
import type { TxDetails } from './ui-bridge';

/**
 * An EIP-1193 provider (the standard interface every wallet exposes) whose signing key lives only in this browser. It is announced
 * through EIP-6963 like any other wallet (announce.ts), so Tidewire's existing connect, "sign this message", send and swap paths use
 * it with no special case.
 *
 * What it does itself: report the one account and the QIE chain, sign messages and typed data, and sign + broadcast transactions
 * (after the person approves them). Everything else that is a plain READ (balances, calls, receipts) is forwarded to the QIE RPC.
 * What it never does: send a key, a phrase or a passcode anywhere. The only things that leave are ordinary JSON-RPC requests and a
 * transaction ALREADY SIGNED (`eth_sendRawTransaction`), exactly what any wallet sends.
 */

export interface ProviderDeps {
  /** The one chain this wallet works on (QIE; there is no other network to offer). */
  chain: Chain;
  /** Forwards a read (or a raw broadcast) to the chain's RPC. */
  rpc: (method: string, params: unknown[]) => Promise<unknown>;
  /** The unlocked signer, or null while the wallet is locked. */
  getAccount: () => LocalAccount | null;
  /** Asks the person for the passcode and returns the signer (rejects if they cancel). */
  ensureUnlocked: () => Promise<LocalAccount>;
  /** Shows the transaction to the person; true when they approve it. */
  confirm: (details: TxDetails) => Promise<boolean>;
}

export class ProviderRpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderRpcError';
  }
}

export const USER_REJECTED = 4001;
export const UNSUPPORTED_METHOD = 4200;
export const UNRECOGNIZED_CHAIN = 4902;

type Listener = (...args: unknown[]) => void;

export interface LocalProvider {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
  on(event: string, listener: Listener): LocalProvider;
  removeListener(event: string, listener: Listener): LocalProvider;
  /** Tells the app the accounts changed (an empty list means "locked / disconnected"). */
  emit(event: string, ...args: unknown[]): void;
}

const READ_PREFIXES = ['eth_', 'net_', 'web3_'];
/** Methods that must never be forwarded: they would ask a node to sign with a key it does not have, or are handled here. */
const NEVER_FORWARD = new Set([
  'eth_sign',
  'eth_signTransaction',
  'eth_sendTransaction',
  'eth_accounts',
  'eth_requestAccounts',
  'eth_coinbase',
]);

const asParams = (params: unknown): unknown[] => (Array.isArray(params) ? params : []);

export function createLocalProvider(deps: ProviderDeps): LocalProvider {
  const listeners = new Map<string, Set<Listener>>();
  const chainHex = toHex(deps.chain.id);

  const requireAccount = async (): Promise<LocalAccount> =>
    deps.getAccount() ?? deps.ensureUnlocked();

  const sameAddress = (account: LocalAccount, value: unknown): boolean =>
    typeof value === 'string' &&
    isAddress(value, { strict: false }) &&
    getAddress(value) === account.address;

  const provider: LocalProvider = {
    async request({ method, params }) {
      const p = asParams(params);
      switch (method) {
        case 'eth_chainId':
          return chainHex;
        case 'net_version':
          return String(deps.chain.id);
        case 'eth_accounts': {
          const account = deps.getAccount();
          return account ? [account.address] : [];
        }
        case 'eth_requestAccounts': {
          const account = await requireAccount();
          return [account.address];
        }
        case 'wallet_requestPermissions': {
          await requireAccount();
          return [{ parentCapability: 'eth_accounts' }];
        }
        case 'wallet_getPermissions':
          return deps.getAccount() ? [{ parentCapability: 'eth_accounts' }] : [];
        case 'wallet_switchEthereumChain': {
          const wanted = (p[0] as { chainId?: string } | undefined)?.chainId;
          if (wanted?.toLowerCase() === chainHex.toLowerCase()) return null;
          throw new ProviderRpcError(
            UNRECOGNIZED_CHAIN,
            'This wallet only works on the QIE network.',
          );
        }
        case 'wallet_addEthereumChain': {
          const wanted = (p[0] as { chainId?: string } | undefined)?.chainId;
          if (wanted?.toLowerCase() === chainHex.toLowerCase()) return null;
          throw new ProviderRpcError(
            UNSUPPORTED_METHOD,
            'This wallet only works on the QIE network.',
          );
        }
        case 'personal_sign': {
          const account = await requireAccount();
          const [data, address] = p;
          if (!sameAddress(account, address)) {
            throw new ProviderRpcError(
              UNSUPPORTED_METHOD,
              'That is not the address of this wallet.',
            );
          }
          if (typeof data !== 'string' || !/^0x[0-9a-fA-F]*$/.test(data)) {
            throw new ProviderRpcError(UNSUPPORTED_METHOD, 'The message must be hex.');
          }
          return account.signMessage({ message: { raw: data as Hex } });
        }
        case 'eth_signTypedData_v4': {
          const account = await requireAccount();
          const [address, json] = p;
          if (!sameAddress(account, address) || typeof json !== 'string') {
            throw new ProviderRpcError(
              UNSUPPORTED_METHOD,
              'That is not the address of this wallet.',
            );
          }
          const typed = JSON.parse(json) as {
            types: Record<string, unknown>;
            domain: Record<string, unknown>;
            primaryType: string;
            message: Record<string, unknown>;
          };
          const { EIP712Domain: _domainType, ...types } = typed.types as Record<string, unknown>;
          void _domainType;
          return account.signTypedData({ ...typed, types } as unknown as TypedDataDefinition);
        }
        case 'eth_sendTransaction': {
          const account = await requireAccount();
          const tx = (p[0] ?? {}) as {
            from?: string;
            to?: string;
            value?: string;
            data?: string;
            gas?: string;
            nonce?: string;
            gasPrice?: string;
            maxFeePerGas?: string;
            maxPriorityFeePerGas?: string;
          };
          if (tx.from !== undefined && !sameAddress(account, tx.from)) {
            throw new ProviderRpcError(
              UNSUPPORTED_METHOD,
              'That is not the address of this wallet.',
            );
          }
          const value = tx.value ? hexToBigInt(tx.value as Hex) : 0n;
          const approved = await deps.confirm({
            to: tx.to ?? null,
            valueWei: value,
            chainName: deps.chain.name,
            hasData: Boolean(tx.data && tx.data !== '0x'),
          });
          if (!approved) throw new ProviderRpcError(USER_REJECTED, 'You rejected the transaction.');
          // viem prepares the transaction (nonce, gas, fees), signs it HERE with the unlocked key and broadcasts the signed bytes.
          const client = createWalletClient({
            account,
            chain: deps.chain,
            transport: custom({
              request: ({ method: m, params: ps }) => deps.rpc(m, asParams(ps)) as Promise<never>,
            }),
          });
          return client.sendTransaction({
            account,
            chain: deps.chain,
            to: tx.to as Hex | undefined,
            data: tx.data as Hex | undefined,
            value,
            gas: tx.gas ? hexToBigInt(tx.gas as Hex) : undefined,
          });
        }
        default: {
          if (
            NEVER_FORWARD.has(method) ||
            !READ_PREFIXES.some((prefix) => method.startsWith(prefix))
          ) {
            throw new ProviderRpcError(
              UNSUPPORTED_METHOD,
              `This wallet does not support ${method}.`,
            );
          }
          return deps.rpc(method, p);
        }
      }
    },
    on(event, listener) {
      const set = listeners.get(event) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(event, set);
      return provider;
    },
    removeListener(event, listener) {
      listeners.get(event)?.delete(listener);
      return provider;
    },
    emit(event, ...args) {
      listeners.get(event)?.forEach((listener) => listener(...args));
    },
  };
  return provider;
}
