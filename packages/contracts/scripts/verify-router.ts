/**
 * Verifies the deployed router's source on the QIE explorer (Blockscout) using hardhat-verify.
 * It reads deployments/1990.json, so it needs the exact constructor arguments the deploy used.
 * It sends NO transaction and needs no private key.
 *
 *   pnpm --filter @tidewire/contracts verify:router
 */
import hre from 'hardhat';
import { currentChainId } from './lib/clients';
import { DEFAULT_DEPLOYMENTS_DIR, readDeployment } from './lib/deployments';
import { QIE_MAINNET_CHAIN_ID, explorerAddressUrl } from './lib/qie';

async function main() {
  const chainId = currentChainId(hre);
  if (chainId !== QIE_MAINNET_CHAIN_ID) {
    throw new Error('verify-router only applies to QIE Mainnet (run with --network qieMainnet).');
  }
  const record = readDeployment(DEFAULT_DEPLOYMENTS_DIR, chainId);
  if (!record) throw new Error('deployments/1990.json not found: deploy first.');
  if (record.dirty) {
    console.warn(
      'WARNING: the contracts had uncommitted changes when deployed; verification may not match any commit.',
    );
  }

  console.log(`Verifying ${record.router} on ${explorerAddressUrl(chainId, record.router)} ...`);
  try {
    await hre.run('verify:verify', {
      address: record.router,
      constructorArguments: record.constructorArgs,
    });
    console.log('Verified.');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/already verified/i.test(message)) {
      console.log('The source is already verified on the explorer.');
      return;
    }
    console.error(`Verification failed: ${message}`);
    console.error(
      '\nFallback (manual verification in the explorer UI): run `pnpm --filter @tidewire/contracts exec hardhat flatten contracts/TidewireRouter.sol`,\n' +
        'then submit it with compiler 0.8.24, optimizer enabled (200 runs), EVM version paris, and these constructor args:\n' +
        `  ${JSON.stringify(record.constructorArgs)}`,
    );
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
