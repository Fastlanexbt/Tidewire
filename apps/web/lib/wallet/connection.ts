/**
 * THE wallet connection, decided from plain values (no wagmi, no browser) so every state can be tested and every screen of both
 * account types, and the public pay pages, read the same answer. `useWalletConnection()` (use-wallet-connection.ts) feeds it from
 * wagmi, which holds ONE connection per browser for QIE Wallet, MetaMask, Rabby, Coinbase Wallet, WalletConnect, any injected
 * EIP-1193 wallet and the Tidewire Wallet made in this browser.
 *
 *   loading        the page is hydrating, or wagmi is restoring the last connection (connecting / reconnecting): draw a skeleton,
 *                  never "Connect a wallet" (a reload must not flash the prompt)
 *   disconnected   no wallet is connected: the only state where "Connect a wallet" is right
 *   wrong_network  a wallet IS connected, but on another chain than the app's: say "Switch to QIE Mainnet", never "Connect"
 *   connected      a wallet is connected and on the app's chain
 */

export type ConnectionState = 'loading' | 'disconnected' | 'wrong_network' | 'connected';

type Address = `0x${string}`;

export interface ConnectionInput {
  /** False while the page is being hydrated (the browser must draw exactly what the server drew). */
  hydrated: boolean;
  /** False until wagmi has decided whether a remembered wallet is coming back (lib/wallet/restore.ts): no flash of "disconnected". */
  restored: boolean;
  status: 'connected' | 'connecting' | 'reconnecting' | 'disconnected';
  address: Address | undefined;
  chainId: number | undefined;
  /** The chain the app runs on (1990 in production, 31337 on a laptop). */
  appChainId: number;
}

export interface Connection {
  state: ConnectionState;
  /** The connection is still being restored: draw a skeleton. */
  settling: boolean;
  /** A wallet is connected in this browser, on ANY chain. This is the chip's rule. */
  connected: boolean;
  /** Connected and on the app's chain. */
  onChain: boolean;
  /** Connected, but on another chain. */
  wrongNetwork: boolean;
  /** Set only when a wallet is connected. */
  address: Address | undefined;
  chainId: number | undefined;
}

/**
 * When the wallet should be asked to move to the app's chain on its own: only for a connected wallet that is on another chain, and
 * ONCE per wallet-and-chain pair (the key). Null when nothing should be asked.
 */
export function autoSwitchKey(c: Pick<Connection, 'state' | 'address' | 'chainId'>): string | null {
  return c.state === 'wrong_network' && c.address
    ? `${c.address.toLowerCase()}:${c.chainId}`
    : null;
}

export function deriveConnection(input: ConnectionInput): Connection {
  const settling =
    !input.hydrated ||
    !input.restored ||
    input.status === 'connecting' ||
    input.status === 'reconnecting';
  const connected = !settling && input.status === 'connected' && input.address !== undefined;
  const onChain = connected && input.chainId === input.appChainId;
  return {
    state: settling
      ? 'loading'
      : !connected
        ? 'disconnected'
        : onChain
          ? 'connected'
          : 'wrong_network',
    settling,
    connected,
    onChain,
    wrongNetwork: connected && !onChain,
    address: connected ? input.address : undefined,
    chainId: connected ? input.chainId : undefined,
  };
}
