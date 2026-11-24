/**
 * Deploys the Tidewire router (BLOCKCHAIN_ARCHITECTURE.md §6).
 *
 *   Local (needs `pnpm chain:node` running):   pnpm contracts:deploy:local
 *   QIE Mainnet (you run this yourself):       pnpm --filter @tidewire/contracts deploy:mainnet
 *
 * Reads ROUTER_OWNER, FEE_RECIPIENT, COLLECTION_FEE_BPS (default 50), PAYOUT_FEE_BPS (default 0) and
 * SETTLEMENT_TOKEN from the environment. The deployer key (DEPLOYER_PRIVATE_KEY) comes from the shell
 * only. On mainnet nothing is defaulted and MockUSDC is never deployed.
 */
import hre from 'hardhat';
import { currentChainId, getWalletClients } from './lib/clients';
import { DeployError, planDeployment } from './lib/deploy-plan';
import { deployTidewire } from './lib/deploy-router';
import { DEFAULT_DEPLOYMENTS_DIR, readDeployment } from './lib/deployments';
import { QIE_MAINNET_CHAIN_ID } from './lib/qie';

async function main() {
  const chainId = currentChainId(hre);
  const [deployer] = await getWalletClients(hre);
  if (!deployer) {
    throw new DeployError(
      'No deployer account. On QIE Mainnet set DEPLOYER_PRIVATE_KEY in your own shell (never in a file or in chat).',
    );
  }
  const mainnetExists =
    chainId === QIE_MAINNET_CHAIN_ID && readDeployment(DEFAULT_DEPLOYMENTS_DIR, chainId) !== null;
  const plan = planDeployment(chainId, deployer.account.address, process.env, mainnetExists);
  await deployTidewire(hre, plan);
}

main().catch((error) => {
  console.error(error instanceof DeployError ? `\nDeploy refused: ${error.message}` : error);
  process.exitCode = 1;
});
