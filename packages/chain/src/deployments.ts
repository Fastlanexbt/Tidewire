import { addresses } from './addresses';

/** One chain's router deployment (written by the deploy script into addresses.ts). */
export interface Deployment {
  readonly router: `0x${string}`;
  readonly token: {
    readonly symbol: string;
    readonly address: `0x${string}`;
    readonly decimals: number;
  };
  readonly deployBlock: number;
}

export type Deployments = { readonly [chainId: number]: Deployment };

export function findDeployment(chainId: number): Deployment | undefined {
  return (addresses as Deployments)[chainId];
}

/**
 * The router and settlement token for a chain. Throws a clear error when nothing is deployed yet
 * (for example QIE Mainnet before the founder runs the mainnet deploy).
 */
export function getDeployment(chainId: number): Deployment {
  const deployment = findDeployment(chainId);
  if (!deployment) {
    throw new Error(
      `No TidewireRouter deployment is recorded for chain ${chainId}. ` +
        (chainId === 31337
          ? 'Run `pnpm chain:node` and `pnpm contracts:deploy:local`.'
          : 'Deploy it first (see docs/BLOCKCHAIN_ARCHITECTURE.md §6) and commit the regenerated addresses.ts.'),
    );
  }
  return deployment;
}
