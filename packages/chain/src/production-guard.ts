import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';
import { findDeployment } from './deployments';

/**
 * Production must run on QIE Mainnet with the real QUSDC and the router deployed there. This is checked at server start
 * (apps/web/instrumentation.node.ts), in addition to the environment checks in @tidewire/config, so a local chain id, a
 * missing deployment record or a mock token can never reach real users.
 */

/** QUSDC on QIE Mainnet (docs/QIE_ECOSYSTEM.md). Read-only reference for the guard. */
export const QIE_MAINNET_QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';

/** Returns the problems that make a deployment unfit for production (an empty list means it is fine). */
export function productionDeploymentProblems(chainId: number): string[] {
  const problems: string[] = [];
  if (chainId !== QIE_MAINNET_CHAIN_ID) {
    problems.push(
      `CHAIN_ID is ${chainId}; production runs only on QIE Mainnet (${QIE_MAINNET_CHAIN_ID})`,
    );
    return problems;
  }
  const deployment = findDeployment(chainId);
  if (!deployment) {
    problems.push(
      'no TidewireRouter is recorded for chain 1990 in packages/chain/src/addresses.ts',
    );
    return problems;
  }
  if (/^mock/i.test(deployment.token.symbol)) {
    problems.push(`the settlement token for chain 1990 is a mock (${deployment.token.symbol})`);
  }
  if (deployment.token.address.toLowerCase() !== QIE_MAINNET_QUSDC.toLowerCase()) {
    problems.push(
      'the settlement token for chain 1990 is not the QUSDC listed in docs/QIE_ECOSYSTEM.md',
    );
  }
  const local = findDeployment(31337);
  if (local && deployment.router.toLowerCase() === local.router.toLowerCase()) {
    problems.push('the router for chain 1990 is the local development router');
  }
  if (deployment.deployBlock <= 0) {
    problems.push('the router deployment block for chain 1990 is not recorded');
  }
  return problems;
}

/** Throws one error listing every problem (never a secret: only chain ids, symbols and file names). */
export function assertProductionDeployment(chainId: number): void {
  const problems = productionDeploymentProblems(chainId);
  if (problems.length > 0) {
    throw new Error(
      `This build is not fit to run in production:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
  }
}
