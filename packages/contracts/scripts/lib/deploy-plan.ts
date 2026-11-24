import { getAddress, isAddress } from 'viem';
import type { Address } from 'viem';
import { CANONICAL_QUSDC, LOCAL_CHAIN_ID, QIE_MAINNET_CHAIN_ID } from './qie';

export class DeployError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeployError';
  }
}

/** The environment variables the deploy script reads (BLOCKCHAIN_ARCHITECTURE.md §6). */
export interface DeployEnv {
  ROUTER_OWNER?: string;
  FEE_RECIPIENT?: string;
  COLLECTION_FEE_BPS?: string;
  PAYOUT_FEE_BPS?: string;
  SETTLEMENT_TOKEN?: string;
  /** Mainnet only: set to "1" to let the deployer remain the router owner (not recommended). */
  ALLOW_DEPLOYER_AS_OWNER?: string;
  /** Mainnet only: set to "1" to deploy a second router when deployments/1990.json already exists. */
  DEPLOY_FORCE_NEW?: string;
}

export interface DeployPlan {
  chainId: number;
  deployer: Address;
  owner: Address;
  feeRecipient: Address;
  collectionFeeBps: number;
  payoutFeeBps: number;
  /** undefined means "deploy MockUSDC" (local chain only). */
  settlementToken: Address | undefined;
}

const MAX_FEE_BPS = 100;
const blank = (v: string | undefined) =>
  v === undefined || v.trim() === '' ? undefined : v.trim();

function parseBps(name: string, raw: string | undefined, fallback: number): number {
  const v = blank(raw);
  if (v === undefined) return fallback;
  if (!/^\d+$/.test(v))
    throw new DeployError(`${name} must be a whole number of basis points (0 to ${MAX_FEE_BPS}).`);
  const n = Number(v);
  if (n > MAX_FEE_BPS)
    throw new DeployError(`${name} must be at most ${MAX_FEE_BPS} (the contract cap is 1.00%).`);
  return n;
}

function parseAddress(name: string, raw: string | undefined): Address | undefined {
  const v = blank(raw);
  if (v === undefined) return undefined;
  if (!isAddress(v)) throw new DeployError(`${name} is not a valid 0x address.`);
  return getAddress(v);
}

/**
 * Turns the environment into a deploy plan, or refuses with a clear reason.
 * Pure: no network access. Mainnet is deliberately strict.
 */
export function planDeployment(
  chainId: number,
  rawDeployer: string,
  env: DeployEnv,
  mainnetDeploymentExists = false,
): DeployPlan {
  // Wallet clients may report lowercase addresses; compare everything in checksum form.
  const deployer = getAddress(rawDeployer);
  if (chainId !== LOCAL_CHAIN_ID && chainId !== QIE_MAINNET_CHAIN_ID) {
    throw new DeployError(
      `Chain ${chainId} is not used by Tidewire (local ${LOCAL_CHAIN_ID} or QIE Mainnet ${QIE_MAINNET_CHAIN_ID} only; there is no testnet).`,
    );
  }
  const isMainnet = chainId === QIE_MAINNET_CHAIN_ID;

  const collectionFeeBps = parseBps('COLLECTION_FEE_BPS', env.COLLECTION_FEE_BPS, 50);
  const payoutFeeBps = parseBps('PAYOUT_FEE_BPS', env.PAYOUT_FEE_BPS, 0);
  const settlementToken = parseAddress('SETTLEMENT_TOKEN', env.SETTLEMENT_TOKEN);
  const ownerEnv = parseAddress('ROUTER_OWNER', env.ROUTER_OWNER);
  const recipientEnv = parseAddress('FEE_RECIPIENT', env.FEE_RECIPIENT);

  if (!isMainnet) {
    // Local development: sensible defaults, MockUSDC when no token is given.
    return {
      chainId,
      deployer,
      owner: ownerEnv ?? deployer,
      feeRecipient: recipientEnv ?? deployer,
      collectionFeeBps,
      payoutFeeBps,
      settlementToken,
    };
  }

  // ---- QIE Mainnet: real money, so nothing is defaulted. ----
  if (!settlementToken) {
    throw new DeployError(
      'SETTLEMENT_TOKEN is not set. On mainnet the deploy aborts: MockUSDC is NEVER deployed to mainnet. Set it to the canonical QUSDC address.',
    );
  }
  if (settlementToken !== CANONICAL_QUSDC) {
    throw new DeployError(
      `SETTLEMENT_TOKEN is not the canonical QUSDC (${CANONICAL_QUSDC}). Refusing: other mainnet tokens use the symbol "QUSDC".`,
    );
  }
  if (!ownerEnv)
    throw new DeployError(
      'ROUTER_OWNER is not set. On mainnet the owner must be named explicitly (ideally a separate hardware wallet).',
    );
  if (!recipientEnv)
    throw new DeployError(
      'FEE_RECIPIENT is not set. On mainnet the fee recipient (treasury) must be named explicitly.',
    );
  if (ownerEnv === deployer && env.ALLOW_DEPLOYER_AS_OWNER !== '1') {
    throw new DeployError(
      'ROUTER_OWNER equals the deployer. The owner should be a separate wallet; set ALLOW_DEPLOYER_AS_OWNER=1 only if you really intend this.',
    );
  }
  if (mainnetDeploymentExists && env.DEPLOY_FORCE_NEW !== '1') {
    throw new DeployError(
      'deployments/1990.json already exists. Refusing to deploy a second router; set DEPLOY_FORCE_NEW=1 only if you really intend to.',
    );
  }
  return {
    chainId,
    deployer,
    owner: ownerEnv,
    feeRecipient: recipientEnv,
    collectionFeeBps,
    payoutFeeBps,
    settlementToken,
  };
}
