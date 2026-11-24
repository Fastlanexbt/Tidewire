import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { formatEther, getAddress, parseEther } from 'viem';
import type { Address, Hex } from 'viem';
import type { HardhatRuntimeEnvironment } from 'hardhat/types';
import { currentChainId, getPublicClient, getWalletClients } from './clients';
import {
  DEFAULT_ADDRESSES_FILE,
  DEFAULT_DEPLOYMENTS_DIR,
  writeAddressesFile,
  writeDeployment,
} from './deployments';
import type { DeploymentRecord } from './deployments';
import { DeployError } from './deploy-plan';
import type { DeployPlan } from './deploy-plan';
import { QIE_MAINNET_CHAIN_ID, explorerAddressUrl, explorerTxUrl } from './qie';
import { inspectToken } from '../verify-token';

export interface DeployOptions {
  deploymentsDir?: string;
  addressesFile?: string;
  /** Seconds to wait before the first mainnet transaction (so you can press Ctrl+C). */
  countdownSeconds?: number;
  log?: (line: string) => void;
}

const MIN_MAINNET_BALANCE = parseEther('0.05');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Best-effort provenance of the code being deployed. */
function gitInfo(): { commit: string; dirty: boolean } {
  const cwd = path.resolve(__dirname, '..', '..');
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    const status = execFileSync(
      'git',
      ['status', '--porcelain', '--', 'contracts', 'package.json'],
      { cwd, encoding: 'utf8' },
    ).trim();
    return { commit, dirty: status.length > 0 };
  } catch {
    return { commit: 'unknown', dirty: false };
  }
}

/**
 * Deploys TidewireRouter (and MockUSDC on the local chain only), allowlists the token, starts the
 * ownership transfer, and records the result in deployments/{chainId}.json and addresses.ts.
 * Never deploys MockUSDC on mainnet.
 */
export async function deployTidewire(
  hre: HardhatRuntimeEnvironment,
  plan: DeployPlan,
  options: DeployOptions = {},
): Promise<DeploymentRecord> {
  const log = options.log ?? ((line: string) => console.log(line));
  const deploymentsDir = options.deploymentsDir ?? DEFAULT_DEPLOYMENTS_DIR;
  const addressesFile = options.addressesFile ?? DEFAULT_ADDRESSES_FILE;
  const isMainnet = plan.chainId === QIE_MAINNET_CHAIN_ID;

  if (currentChainId(hre) !== plan.chainId)
    throw new DeployError('The connected chain does not match the deploy plan.');
  const publicClient = await getPublicClient(hre);
  const [wallet] = await getWalletClients(hre);
  if (!wallet)
    throw new DeployError(
      'No deployer account. On QIE Mainnet set DEPLOYER_PRIVATE_KEY in your shell.',
    );
  if (getAddress(wallet.account.address) !== plan.deployer)
    throw new DeployError('The deployer account does not match the plan.');

  // ---- Pre-flight (read-only) ----
  if (plan.settlementToken) {
    const report = await inspectToken(hre, plan.settlementToken);
    if (report.problems.length > 0) {
      throw new DeployError(
        `The settlement token failed its checks:\n - ${report.problems.join('\n - ')}`,
      );
    }
    log(`Settlement token OK: ${report.symbol} (${report.decimals} decimals) at ${report.address}`);
  } else {
    log('No SETTLEMENT_TOKEN set: deploying MockUSDC (local chain only).');
  }
  if (isMainnet) {
    const balance = await publicClient.getBalance({ address: plan.deployer });
    if (balance < MIN_MAINNET_BALANCE) {
      throw new DeployError(
        `The deployer holds ${formatEther(balance)} QIE; at least ${formatEther(MIN_MAINNET_BALANCE)} QIE is required for network fees.`,
      );
    }
  }

  // Provenance only matters on mainnet; on the local chain it would just churn the recorded file.
  const git = isMainnet ? gitInfo() : { commit: null as string | null, dirty: false };
  log(`
==================== DEPLOYMENT PLAN ====================
Chain:               ${plan.chainId}${isMainnet ? ' (QIE MAINNET: real funds)' : ' (local)'}
Deployer:            ${plan.deployer}
Final owner:         ${plan.owner}${plan.owner === plan.deployer ? '' : '  (must call acceptOwnership())'}
Fee recipient:       ${plan.feeRecipient}
Collection fee:      ${plan.collectionFeeBps} bps
Payout fee:          ${plan.payoutFeeBps} bps
Settlement token:    ${plan.settlementToken ?? 'MockUSDC (will be deployed)'}
${isMainnet ? `Source commit:       ${git.commit}${git.dirty ? '  (WARNING: uncommitted changes in contracts/)' : ''}\n` : ''}=========================================================`);
  if (isMainnet && git.dirty)
    log(
      'WARNING: the contract sources have uncommitted changes, so the deployed code will not match any commit.',
    );

  const countdown = options.countdownSeconds ?? (isMainnet ? 10 : 0);
  for (let s = countdown; s > 0; s--) {
    process.stdout.write(`\rDeploying in ${s}s. Press Ctrl+C to cancel...  `);
    await sleep(1000);
  }
  if (countdown > 0) process.stdout.write('\n');

  const clients = { client: { public: publicClient, wallet } } as const;
  const wait = async (hash: Hex) => {
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new DeployError(`Transaction ${hash} failed.`);
    return receipt;
  };

  // ---- 1. Token ----
  let token: Address;
  let isMock = false;
  if (plan.settlementToken) {
    token = plan.settlementToken;
  } else {
    if (isMainnet) throw new DeployError('Refusing to deploy MockUSDC on mainnet.');
    const mock = await hre.viem.deployContract('MockUSDC', [], clients);
    token = getAddress(mock.address);
    isMock = true;
    log(`MockUSDC deployed: ${token}`);
  }

  // ---- 2. Router (the deployer is the initial owner so it can allowlist the token) ----
  const artifact = await hre.artifacts.readArtifact('TidewireRouter');
  const constructorArgs: [Address, Address, number, number] = [
    plan.deployer,
    plan.feeRecipient,
    plan.collectionFeeBps,
    plan.payoutFeeBps,
  ];
  const deployHash = await wallet.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode as Hex,
    args: constructorArgs,
    account: wallet.account,
    chain: wallet.chain,
  });
  const deployReceipt = await wait(deployHash);
  if (!deployReceipt.contractAddress)
    throw new DeployError('The deployment receipt has no contract address.');
  const routerAddress = getAddress(deployReceipt.contractAddress);
  log(`TidewireRouter deployed: ${routerAddress} (block ${deployReceipt.blockNumber})`);
  const router = await hre.viem.getContractAt('TidewireRouter', routerAddress, clients);

  // ---- 3. Allowlist the settlement token ----
  await wait(await router.write.setTokenAllowed([token, true]));

  // ---- 4. Hand ownership to the final owner (two-step: the owner must accept) ----
  const ownershipPending = plan.owner !== plan.deployer;
  if (ownershipPending) await wait(await router.write.transferOwnership([plan.owner]));

  // ---- 5. Verify the final on-chain state matches the plan ----
  const [allowed, onChainRecipient, collectionBps, payoutBps, onChainOwner, pendingOwner] =
    await Promise.all([
      router.read.allowedTokens([token]),
      router.read.feeRecipient(),
      router.read.collectionFeeBps(),
      router.read.payoutFeeBps(),
      router.read.owner(),
      router.read.pendingOwner(),
    ]);
  const problems: string[] = [];
  if (!allowed) problems.push('the settlement token is not allowlisted');
  if (getAddress(onChainRecipient) !== plan.feeRecipient) problems.push('fee recipient mismatch');
  if (collectionBps !== plan.collectionFeeBps) problems.push('collection fee mismatch');
  if (payoutBps !== plan.payoutFeeBps) problems.push('payout fee mismatch');
  if (
    ownershipPending
      ? getAddress(pendingOwner) !== plan.owner
      : getAddress(onChainOwner) !== plan.owner
  )
    problems.push('ownership state mismatch');
  if (problems.length > 0)
    throw new DeployError(`Post-deploy checks failed: ${problems.join('; ')}`);

  const tokenReport = await inspectToken(hre, token);
  const record: DeploymentRecord = {
    chainId: plan.chainId,
    network: hre.network.name,
    router: routerAddress,
    token: {
      address: token,
      symbol: tokenReport.symbol ?? '',
      decimals: tokenReport.decimals ?? 6,
      isMock,
    },
    deployBlock: Number(deployReceipt.blockNumber),
    txHash: deployHash,
    deployer: plan.deployer,
    owner: plan.owner,
    ownershipPending,
    feeRecipient: plan.feeRecipient,
    collectionFeeBps: plan.collectionFeeBps,
    payoutFeeBps: plan.payoutFeeBps,
    constructorArgs,
    commit: git.commit,
    dirty: git.dirty,
  };
  const file = writeDeployment(deploymentsDir, record);
  writeAddressesFile(deploymentsDir, addressesFile);

  log(
    `\nDeployment recorded in ${path.relative(process.cwd(), file)} and ${path.relative(process.cwd(), addressesFile)}`,
  );
  const routerLink = explorerAddressUrl(plan.chainId, routerAddress);
  const txLink = explorerTxUrl(plan.chainId, deployHash);
  if (routerLink) log(`Router:      ${routerLink}`);
  if (txLink) log(`Deploy tx:   ${txLink}`);
  if (ownershipPending) {
    log(
      `\nNEXT: ownership is PENDING. ${plan.owner} must call acceptOwnership() on the router before it can administer it.`,
    );
  }
  if (isMainnet)
    log('NEXT: verify the source with:  pnpm --filter @tidewire/contracts verify:router');
  return record;
}
