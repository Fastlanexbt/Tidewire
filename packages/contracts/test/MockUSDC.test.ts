import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { expect } from 'chai';
import { ONE, deployFixture } from './helpers';

describe('MockUSDC (local development stand-in for QUSDC)', () => {
  it('has 6 decimals like QUSDC, and a name and symbol that cannot be mistaken for it', async () => {
    const { usdc } = await loadFixture(deployFixture);
    expect(await usdc.read.decimals()).to.equal(6);
    expect(await usdc.read.name()).to.equal('Mock QUSDC');
    expect(await usdc.read.symbol()).to.equal('mQUSDC');
  });

  it('lets anyone mint (open mint: local and test chains only, never mainnet)', async () => {
    const { usdc, stranger } = await loadFixture(deployFixture);
    const supplyBefore = await usdc.read.totalSupply();
    await usdc.write.mint([stranger.account.address, 5n * ONE], { account: stranger.account });
    expect(await usdc.read.balanceOf([stranger.account.address])).to.equal(5n * ONE);
    expect(await usdc.read.totalSupply()).to.equal(supplyBefore + 5n * ONE);
  });
});
