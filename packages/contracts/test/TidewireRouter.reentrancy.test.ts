import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { expect } from 'chai';
import hre from 'hardhat';
import { ONE, addr, deployFixture, refOf, revertOf } from './helpers';

// ReentrantToken.Attack enum: 1 = re-enter pay, 2 = re-enter payout, 3 = re-enter batchPayout
const ATTACKS = [
  { id: 1, name: 'pay' },
  { id: 2, name: 'payout' },
  { id: 3, name: 'batchPayout' },
] as const;

describe('TidewireRouter: reentrancy', () => {
  async function reentrantFixture() {
    const base = await deployFixture();
    const token = await hre.viem.deployContract('ReentrantToken');
    // A hostile token only matters if the owner allowlists it; allowlist it to prove the guard still holds.
    await base.router.write.setTokenAllowed([token.address, true]);
    await token.write.mint([base.payer.account.address, 1_000n * ONE]);
    await token.write.approve([base.router.address, 1_000n * ONE], { account: base.payer.account });
    return { ...base, token };
  }

  const outer = [
    {
      name: 'pay',
      call: (f: Awaited<ReturnType<typeof reentrantFixture>>) =>
        f.router.write.pay(
          [refOf('outer-pay'), f.token.address, f.merchant.account.address, 10n * ONE],
          { account: f.payer.account },
        ),
    },
    {
      name: 'payout',
      call: (f: Awaited<ReturnType<typeof reentrantFixture>>) =>
        f.router.write.payout(
          [refOf('outer-payout'), f.token.address, f.recipient.account.address, 10n * ONE],
          { account: f.payer.account },
        ),
    },
    {
      name: 'batchPayout',
      call: (f: Awaited<ReturnType<typeof reentrantFixture>>) =>
        f.router.write.batchPayout(
          [refOf('outer-batch'), f.token.address, [refOf('outer-line')], [addr(1)], [10n * ONE]],
          {
            account: f.payer.account,
          },
        ),
    },
  ];

  for (const o of outer) {
    for (const inner of ATTACKS) {
      it(`a token that re-enters ${inner.name}() from inside ${o.name}() is blocked by the guard`, async () => {
        const f = await loadFixture(reentrantFixture);
        await f.token.write.arm([f.router.address, inner.id]);
        const r = await revertOf(() => o.call(f));
        expect(r.name).to.equal('ReentrancyGuardReentrantCall');
        // Nothing moved: the whole outer transaction reverted.
        expect(await f.token.read.balanceOf([f.payer.account.address])).to.equal(1_000n * ONE);
      });
    }
  }

  it('the same token behaves normally when it does not attack (the guard only blocks re-entry)', async () => {
    const f = await loadFixture(reentrantFixture);
    await f.token.write.arm([f.router.address, 0]);
    await f.router.write.pay(
      [refOf('calm'), f.token.address, f.merchant.account.address, 10n * ONE],
      { account: f.payer.account },
    );
    // 10.00 less the 0.50% collection fee
    expect(await f.token.read.balanceOf([f.merchant.account.address])).to.equal(
      10n * ONE - (10n * ONE * 50n) / 10_000n,
    );
  });
});
