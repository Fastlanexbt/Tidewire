import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import hre from 'hardhat';
import { getAddress } from 'viem';
import { DeployError, planDeployment } from '../scripts/lib/deploy-plan';
import { deployTidewire } from '../scripts/lib/deploy-router';
import { readDeployment, renderAddresses } from '../scripts/lib/deployments';
import type { DeploymentRecord } from '../scripts/lib/deployments';
import { CANONICAL_QUSDC } from '../scripts/lib/qie';
import { inspectToken } from '../scripts/verify-token';

const DEPLOYER = getAddress('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
const OWNER = getAddress('0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
const TREASURY = getAddress('0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC');

function refused(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof DeployError) return error.message;
    throw error;
  }
  throw new Error('expected the plan to be refused');
}

describe('deploy plan: local chain', () => {
  it('defaults to the deployer as owner and fee recipient, 50/0 bps, and deploys MockUSDC', () => {
    const plan = planDeployment(31337, DEPLOYER, {});
    expect(plan).to.deep.equal({
      chainId: 31337,
      deployer: DEPLOYER,
      owner: DEPLOYER,
      feeRecipient: DEPLOYER,
      collectionFeeBps: 50,
      payoutFeeBps: 0,
      settlementToken: undefined,
    });
  });

  it('normalizes a lowercase deployer address (wallet clients report lowercase)', () => {
    const plan = planDeployment(31337, DEPLOYER.toLowerCase(), {});
    expect(plan.deployer).to.equal(DEPLOYER);
    expect(plan.owner).to.equal(DEPLOYER);
  });

  it('accepts overrides and validates fee bounds', () => {
    const plan = planDeployment(31337, DEPLOYER, {
      ROUTER_OWNER: OWNER,
      FEE_RECIPIENT: TREASURY,
      COLLECTION_FEE_BPS: '75',
      PAYOUT_FEE_BPS: '10',
    });
    expect(plan.owner).to.equal(OWNER);
    expect(plan.feeRecipient).to.equal(TREASURY);
    expect(plan.collectionFeeBps).to.equal(75);
    expect(plan.payoutFeeBps).to.equal(10);
    expect(
      refused(() => planDeployment(31337, DEPLOYER, { COLLECTION_FEE_BPS: '101' })),
    ).to.contain('at most 100');
    expect(refused(() => planDeployment(31337, DEPLOYER, { PAYOUT_FEE_BPS: '-1' }))).to.contain(
      'whole number',
    );
    expect(
      refused(() => planDeployment(31337, DEPLOYER, { COLLECTION_FEE_BPS: '0.5' })),
    ).to.contain('whole number');
    expect(refused(() => planDeployment(31337, DEPLOYER, { ROUTER_OWNER: 'nope' }))).to.contain(
      'not a valid',
    );
  });

  it('refuses any chain that is not local or QIE Mainnet (there is no testnet)', () => {
    expect(refused(() => planDeployment(1983, DEPLOYER, {}))).to.contain('no testnet');
    expect(refused(() => planDeployment(1, DEPLOYER, {}))).to.contain('not used by Tidewire');
  });
});

describe('deploy plan: QIE Mainnet (strict)', () => {
  const ok = { SETTLEMENT_TOKEN: CANONICAL_QUSDC, ROUTER_OWNER: OWNER, FEE_RECIPIENT: TREASURY };

  it('accepts a complete, canonical configuration', () => {
    const plan = planDeployment(1990, DEPLOYER, ok);
    expect(plan.settlementToken).to.equal(CANONICAL_QUSDC);
    expect(plan.owner).to.equal(OWNER);
    expect(plan.collectionFeeBps).to.equal(50);
    expect(plan.payoutFeeBps).to.equal(0);
  });

  it('aborts when SETTLEMENT_TOKEN is unset: MockUSDC is never deployed to mainnet', () => {
    expect(
      refused(() =>
        planDeployment(1990, DEPLOYER, { ROUTER_OWNER: OWNER, FEE_RECIPIENT: TREASURY }),
      ),
    ).to.contain('NEVER deployed to mainnet');
  });

  it('refuses a token that is not the canonical QUSDC', () => {
    const wusdc = '0xA6d5BadE588699aD37dc29110aca0852575e26cb';
    expect(
      refused(() => planDeployment(1990, DEPLOYER, { ...ok, SETTLEMENT_TOKEN: wusdc })),
    ).to.contain('not the canonical QUSDC');
  });

  it('requires the owner and fee recipient to be named (nothing defaults to the deployer)', () => {
    expect(
      refused(() =>
        planDeployment(1990, DEPLOYER, {
          SETTLEMENT_TOKEN: CANONICAL_QUSDC,
          FEE_RECIPIENT: TREASURY,
        }),
      ),
    ).to.contain('ROUTER_OWNER');
    expect(
      refused(() =>
        planDeployment(1990, DEPLOYER, { SETTLEMENT_TOKEN: CANONICAL_QUSDC, ROUTER_OWNER: OWNER }),
      ),
    ).to.contain('FEE_RECIPIENT');
  });

  it('refuses the deployer as owner (even when the wallet reports a lowercase address) unless explicitly allowed', () => {
    const asOwner = { ...ok, ROUTER_OWNER: DEPLOYER };
    expect(refused(() => planDeployment(1990, DEPLOYER, asOwner))).to.contain('separate wallet');
    expect(refused(() => planDeployment(1990, DEPLOYER.toLowerCase(), asOwner))).to.contain(
      'separate wallet',
    );
    expect(
      planDeployment(1990, DEPLOYER, { ...asOwner, ALLOW_DEPLOYER_AS_OWNER: '1' }).owner,
    ).to.equal(DEPLOYER);
  });

  it('refuses a second mainnet router unless forced', () => {
    expect(refused(() => planDeployment(1990, DEPLOYER, ok, true))).to.contain('already exists');
    expect(planDeployment(1990, DEPLOYER, { ...ok, DEPLOY_FORCE_NEW: '1' }, true).chainId).to.equal(
      1990,
    );
  });
});

describe('deployTidewire (in-process local chain)', () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tidewire-deploy-'));
  const quiet = { log: () => undefined, countdownSeconds: 0 };

  it('deploys MockUSDC and the router, allowlists the token, and records the result', async () => {
    const dir = tmp();
    const addressesFile = path.join(dir, 'addresses.ts');
    const record = await deployTidewire(hre, planDeployment(31337, DEPLOYER, {}), {
      ...quiet,
      deploymentsDir: dir,
      addressesFile,
    });

    expect(record.token.isMock).to.equal(true);
    expect(record.token.symbol).to.equal('mQUSDC');
    expect(record.token.decimals).to.equal(6);
    expect(record.ownershipPending).to.equal(false);
    expect(record.commit).to.equal(null); // provenance is only recorded on mainnet
    expect(record.constructorArgs).to.deep.equal([DEPLOYER, DEPLOYER, 50, 0]);
    expect(record.deployBlock).to.be.a('number');

    const router = await hre.viem.getContractAt('TidewireRouter', record.router);
    expect(await router.read.allowedTokens([record.token.address])).to.equal(true);
    expect(getAddress(await router.read.owner())).to.equal(DEPLOYER);

    // The JSON file and the generated addresses.ts both exist and agree.
    expect(readDeployment(dir, 31337)?.router).to.equal(record.router);
    const generated = fs.readFileSync(addressesFile, 'utf8');
    expect(generated).to.contain(record.router);
    expect(generated).to.contain(record.token.address);
    expect(generated).to.contain('deployBlock: 0'); // local chain: scan from genesis
  });

  it('starts a two-step ownership transfer when the final owner is not the deployer', async () => {
    const dir = tmp();
    const record = await deployTidewire(
      hre,
      planDeployment(31337, DEPLOYER, {
        ROUTER_OWNER: OWNER,
        FEE_RECIPIENT: TREASURY,
        COLLECTION_FEE_BPS: '30',
        PAYOUT_FEE_BPS: '5',
      }),
      {
        ...quiet,
        deploymentsDir: dir,
        addressesFile: path.join(dir, 'addresses.ts'),
      },
    );
    expect(record.ownershipPending).to.equal(true);
    expect(record.constructorArgs).to.deep.equal([DEPLOYER, TREASURY, 30, 5]); // the deployer is the initial owner

    const router = await hre.viem.getContractAt('TidewireRouter', record.router);
    expect(getAddress(await router.read.owner())).to.equal(DEPLOYER); // not yet transferred
    expect(getAddress(await router.read.pendingOwner())).to.equal(OWNER);
    expect(await router.read.collectionFeeBps()).to.equal(30);
    expect(await router.read.payoutFeeBps()).to.equal(5);

    const [, ownerWallet] = await hre.viem.getWalletClients();
    await router.write.acceptOwnership({ account: ownerWallet!.account });
    expect(getAddress(await router.read.owner())).to.equal(OWNER);
  });

  it('uses an existing settlement token when one is given (and does not deploy a mock)', async () => {
    const existing = await hre.viem.deployContract('MockUSDC');
    const dir = tmp();
    const record = await deployTidewire(
      hre,
      planDeployment(31337, DEPLOYER, { SETTLEMENT_TOKEN: existing.address }),
      {
        ...quiet,
        deploymentsDir: dir,
        addressesFile: path.join(dir, 'addresses.ts'),
      },
    );
    expect(record.token.address).to.equal(getAddress(existing.address));
    expect(record.token.isMock).to.equal(false);
  });

  it('refuses a settlement token with no contract code', async () => {
    const dir = tmp();
    let message = '';
    try {
      await deployTidewire(hre, planDeployment(31337, DEPLOYER, { SETTLEMENT_TOKEN: TREASURY }), {
        ...quiet,
        deploymentsDir: dir,
        addressesFile: path.join(dir, 'addresses.ts'),
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).to.contain('no contract code');
    expect(fs.existsSync(path.join(dir, '31337.json'))).to.equal(false);
  });
});

describe('addresses.ts rendering', () => {
  const record = (chainId: number, deployBlock: number): DeploymentRecord => ({
    chainId,
    network: 'x',
    router: getAddress('0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512'),
    token: { address: CANONICAL_QUSDC, symbol: 'QUSDC', decimals: 6, isMock: false },
    deployBlock,
    txHash: `0x${'11'.repeat(32)}`,
    deployer: DEPLOYER,
    owner: OWNER,
    ownershipPending: true,
    feeRecipient: TREASURY,
    collectionFeeBps: 50,
    payoutFeeBps: 0,
    constructorArgs: [DEPLOYER, TREASURY, 50, 0],
    commit: null,
    dirty: false,
  });

  it('renders an empty object when nothing is deployed', () => {
    expect(renderAddresses([])).to.contain(
      'export const addresses = {\n\n} as const satisfies Deployments;',
    );
  });

  it('keeps the real deploy block for mainnet and uses 0 for the local chain', () => {
    const text = renderAddresses([record(1990, 12_345_678), record(31337, 77)]);
    expect(text).to.contain('deployBlock: 12345678');
    expect(text).to.contain('deployBlock: 0');
    expect(text).to.not.contain('deployBlock: 77');
  });

  it('is deterministic for the same input', () => {
    const records = [record(31337, 5)];
    expect(renderAddresses(records)).to.equal(renderAddresses(records));
  });
});

describe('verify-token (local chain)', () => {
  it('reports OK for a healthy 6-decimal token and flags an address with no code', async () => {
    const token = await hre.viem.deployContract('MockUSDC');
    const good = await inspectToken(hre, token.address);
    expect(good.problems).to.deep.equal([]);
    expect(good.symbol).to.equal('mQUSDC');
    expect(good.decimals).to.equal(6);

    const bad = await inspectToken(hre, TREASURY);
    expect(bad.hasCode).to.equal(false);
    expect(bad.problems[0]).to.contain('no contract code');
  });

  it('rejects something that is not an address', async () => {
    let message = '';
    try {
      await inspectToken(hre, 'not-an-address');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).to.contain('not a valid');
  });
});
