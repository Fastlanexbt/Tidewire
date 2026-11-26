/**
 * Chain switching with the add-chain fallback (BLOCKCHAIN_ARCHITECTURE.md §7): ask the wallet to switch with
 * `wallet_switchEthereumChain`; if it does not know the chain (error 4902) add it with
 * `wallet_addEthereumChain` and switch again. A rejection (4001) is the person saying no: it is reported
 * calmly and never logged as an error. Chain ids are compared as numbers (wallets return lowercase hex).
 */

export interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

export interface ChainParams {
  id: number;
  name: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  rpcUrls: readonly string[];
  explorerUrl?: string;
}

export type SwitchResult =
  { ok: true; added: boolean } | { ok: false; reason: 'rejected' | 'failed'; message: string };

export const toHexChainId = (id: number): string => `0x${id.toString(16)}`;
export const parseChainId = (hex: unknown): number | null =>
  typeof hex === 'string' && /^0x[0-9a-f]+$/i.test(hex) ? Number.parseInt(hex, 16) : null;

function code(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const e = error as {
    code?: unknown;
    cause?: { code?: unknown };
    data?: { originalError?: { code?: unknown } };
  };
  const value = e.code ?? e.cause?.code ?? e.data?.originalError?.code;
  return typeof value === 'number' ? value : undefined;
}

export async function switchToChain(
  provider: Eip1193Provider,
  chain: ChainParams,
): Promise<SwitchResult> {
  const chainId = toHexChainId(chain.id);
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    return { ok: true, added: false };
  } catch (error) {
    const c = code(error);
    if (c === 4001)
      return { ok: false, reason: 'rejected', message: 'You cancelled the network switch.' };
    if (c !== 4902) {
      return {
        ok: false,
        reason: 'failed',
        message: `Your wallet could not switch to ${chain.name}.`,
      };
    }
  }
  try {
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId,
          chainName: chain.name,
          nativeCurrency: chain.nativeCurrency,
          rpcUrls: [...chain.rpcUrls],
          ...(chain.explorerUrl ? { blockExplorerUrls: [chain.explorerUrl] } : {}),
        },
      ],
    });
    // Some wallets switch as part of adding; asking again is harmless and makes the result certain.
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    return { ok: true, added: true };
  } catch (error) {
    if (code(error) === 4001)
      return { ok: false, reason: 'rejected', message: 'You cancelled adding the network.' };
    return { ok: false, reason: 'failed', message: `Your wallet could not add ${chain.name}.` };
  }
}
