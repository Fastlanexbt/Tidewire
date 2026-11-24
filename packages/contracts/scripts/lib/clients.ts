import type { PublicClient, WalletClient } from '@nomicfoundation/hardhat-viem/types';
import type { HardhatRuntimeEnvironment } from 'hardhat/types';
import { chainOverride } from './qie';

export function currentChainId(hre: HardhatRuntimeEnvironment): number {
  const chainId = hre.network.config.chainId;
  if (chainId === undefined)
    throw new Error(`Network "${hre.network.name}" has no chainId configured.`);
  return chainId;
}

/** Public client with the QIE chain override applied where needed (viem has no built-in QIE chain). */
export async function getPublicClient(hre: HardhatRuntimeEnvironment): Promise<PublicClient> {
  const chain = chainOverride(currentChainId(hre));
  return hre.viem.getPublicClient(chain ? { chain } : undefined);
}

/** Wallet clients for the configured accounts (empty on QIE Mainnet without DEPLOYER_PRIVATE_KEY). */
export async function getWalletClients(hre: HardhatRuntimeEnvironment): Promise<WalletClient[]> {
  const chain = chainOverride(currentChainId(hre));
  return hre.viem.getWalletClients(chain ? { chain } : undefined);
}
