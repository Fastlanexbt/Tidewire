import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { expect } from 'chai';
import hre from 'hardhat';
import { getAddress } from 'viem';
import {
  ONE,
  ZERO_ADDRESS,
  ZERO_BYTES32,
  deployFixture,
  eventsOf,
  mined,
  refOf,
  revertOf,
} from './helpers';

// 1,250.50 at 50 bps: fee = floor(1_250_500_000 * 50 / 10_000) = 6_252_500
const AMOUNT = 1_250_500_000n;
const FEE = 6_252_500n;

describe('TidewireRouter: pay', () => {
  it('pays the merchant amount - fee, the treasury the fee, and never holds a balance', async () => {
    const { router, usdc, payer, merchant, treasury, publicClient } =
      await loadFixture(deployFixture);
    const before = {
      payer: await usdc.read.balanceOf([payer.account.address]),
      merchant: await usdc.read.balanceOf([merchant.account.address]),
      treasury: await usdc.read.balanceOf([treasury.account.address]),
    };
    const ref = refOf('pay-basic');
    const receipt = await mined(
      publicClient,
      await router.write.pay([ref, usdc.address, merchant.account.address, AMOUNT], {
        account: payer.account,
      }),
    );

    expect((await usdc.read.balanceOf([merchant.account.address])) - before.merchant).to.equal(
      AMOUNT - FEE,
    );
    expect((await usdc.read.balanceOf([treasury.account.address])) - before.treasury).to.equal(FEE);
    expect(before.payer - (await usdc.read.balanceOf([payer.account.address]))).to.equal(AMOUNT);
    expect(await usdc.read.balanceOf([router.address])).to.equal(0n);

    const events = eventsOf(router.abi, receipt, 'PaymentSettled');
    expect(events).to.have.length(1);
    const args = events[0]!.args;
    expect(args.ref).to.equal(ref);
    expect(getAddress(String(args.payer))).to.equal(getAddress(payer.account.address));
    expect(getAddress(String(args.merchant))).to.equal(getAddress(merchant.account.address));
    expect(getAddress(String(args.token))).to.equal(getAddress(usdc.address));
    expect(args.amount).to.equal(AMOUNT);
    expect(args.fee).to.equal(FEE);
  });

  it('makes exactly two token transfers when there is a fee', async () => {
    const { router, usdc, payer, merchant, publicClient } = await loadFixture(deployFixture);
    const receipt = await mined(
      publicClient,
      await router.write.pay(
        [refOf('two-transfers'), usdc.address, merchant.account.address, AMOUNT],
        { account: payer.account },
      ),
    );
    expect(eventsOf(usdc.abi, receipt, 'Transfer')).to.have.length(2);
  });

  it('makes only one token transfer when the fee is 0', async () => {
    const { router, usdc, payer, merchant, treasury, publicClient } =
      await loadFixture(deployFixture);
    await router.write.setFees([0, 0]);
    const receipt = await mined(
      publicClient,
      await router.write.pay([refOf('fee-zero'), usdc.address, merchant.account.address, AMOUNT], {
        account: payer.account,
      }),
    );
    expect(eventsOf(usdc.abi, receipt, 'Transfer')).to.have.length(1);
    expect(await usdc.read.balanceOf([treasury.account.address])).to.equal(0n);
    expect(eventsOf(router.abi, receipt, 'PaymentSettled')[0]?.args.fee).to.equal(0n);
  });

  it("rounds the fee down in the payer's favour (a tiny amount can carry no fee)", async () => {
    const { router, usdc, payer, merchant, treasury, publicClient } =
      await loadFixture(deployFixture);
    // floor(199 * 50 / 10_000) = 0, even though the fee rate is 0.5%
    const receipt = await mined(
      publicClient,
      await router.write.pay([refOf('tiny'), usdc.address, merchant.account.address, 199n], {
        account: payer.account,
      }),
    );
    expect(eventsOf(usdc.abi, receipt, 'Transfer')).to.have.length(1);
    expect(await usdc.read.balanceOf([merchant.account.address])).to.equal(199n);
    expect(await usdc.read.balanceOf([treasury.account.address])).to.equal(0n);
  });

  it('quoteCollection matches what pay charges', async () => {
    const { router } = await loadFixture(deployFixture);
    const [fee, merchantReceives] = await router.read.quoteCollection([AMOUNT]);
    expect(fee).to.equal(FEE);
    expect(merchantReceives).to.equal(AMOUNT - FEE);
  });

  describe('reverts', () => {
    it('rejects a token that is not allowlisted', async () => {
      const { router, payer, merchant } = await loadFixture(deployFixture);
      const other = await hre.viem.deployContract('MockUSDC');
      const r = await revertOf(() =>
        router.write.pay([refOf(1), other.address, merchant.account.address, ONE], {
          account: payer.account,
        }),
      );
      expect(r.name).to.equal('TokenNotAllowed');
      expect(r.args).to.deep.equal([getAddress(other.address)]);
    });

    it('rejects a zero amount, a zero ref and a zero merchant', async () => {
      const { router, usdc, payer, merchant } = await loadFixture(deployFixture);
      const pay = (ref: `0x${string}`, to: `0x${string}`, amount: bigint) =>
        router.write.pay([ref, usdc.address, to, amount], { account: payer.account });
      expect((await revertOf(() => pay(refOf(1), merchant.account.address, 0n))).name).to.equal(
        'ZeroAmount',
      );
      expect(
        (await revertOf(() => pay(ZERO_BYTES32, merchant.account.address, ONE))).name,
      ).to.equal('ZeroRef');
      expect((await revertOf(() => pay(refOf(1), ZERO_ADDRESS, ONE))).name).to.equal('ZeroAddress');
    });

    it('rejects when the allowance is too low (ERC20InsufficientAllowance)', async () => {
      const { router, usdc, merchant, stranger } = await loadFixture(deployFixture);
      await usdc.write.mint([stranger.account.address, 10n * ONE]);
      await usdc.write.approve([router.address, ONE], { account: stranger.account });
      const r = await revertOf(() =>
        router.write.pay([refOf(1), usdc.address, merchant.account.address, 5n * ONE], {
          account: stranger.account,
        }),
      );
      expect(r.name).to.equal('ERC20InsufficientAllowance');
    });

    it('rejects when the payer balance is too low (ERC20InsufficientBalance)', async () => {
      const { router, usdc, merchant, stranger } = await loadFixture(deployFixture);
      await usdc.write.approve([router.address, 5n * ONE], { account: stranger.account });
      const r = await revertOf(() =>
        router.write.pay([refOf(1), usdc.address, merchant.account.address, 5n * ONE], {
          account: stranger.account,
        }),
      );
      expect(r.name).to.equal('ERC20InsufficientBalance');
    });

    it('rejects while paused', async () => {
      const { router, usdc, payer, merchant } = await loadFixture(deployFixture);
      await router.write.pause();
      const r = await revertOf(() =>
        router.write.pay([refOf(1), usdc.address, merchant.account.address, ONE], {
          account: payer.account,
        }),
      );
      expect(r.name).to.equal('EnforcedPause');
    });
  });

  describe('replay protection', () => {
    it('an identical pay reverts AlreadySettled', async () => {
      const { router, usdc, payer, merchant, publicClient } = await loadFixture(deployFixture);
      const ref = refOf('replay');
      const args = [ref, usdc.address, merchant.account.address, AMOUNT] as const;
      await mined(publicClient, await router.write.pay([...args], { account: payer.account }));
      const r = await revertOf(() => router.write.pay([...args], { account: payer.account }));
      expect(r.name).to.equal('AlreadySettled');
      expect(r.args).to.deep.equal([ref]);
    });

    it('an identical payment from a different payer is also rejected (same parameters = already paid)', async () => {
      const { router, usdc, payer, payer2, merchant, publicClient } =
        await loadFixture(deployFixture);
      const args = [refOf('replay-2'), usdc.address, merchant.account.address, AMOUNT] as const;
      await mined(publicClient, await router.write.pay([...args], { account: payer.account }));
      const r = await revertOf(() => router.write.pay([...args], { account: payer2.account }));
      expect(r.name).to.equal('AlreadySettled');
    });

    it('the same ref with a different amount SUCCEEDS (a front-runner cannot block the real payment)', async () => {
      const { router, usdc, payer, merchant, publicClient } = await loadFixture(deployFixture);
      const ref = refOf('front-run');
      // The attacker copies the ref with a different (dust) amount first.
      await mined(
        publicClient,
        await router.write.pay([ref, usdc.address, merchant.account.address, 1n], {
          account: payer.account,
        }),
      );
      // The legitimate payment with the same ref and the real amount still goes through.
      const receipt = await mined(
        publicClient,
        await router.write.pay([ref, usdc.address, merchant.account.address, AMOUNT], {
          account: payer.account,
        }),
      );
      expect(eventsOf(router.abi, receipt, 'PaymentSettled')[0]?.args.amount).to.equal(AMOUNT);
    });

    it('the same ref with a different merchant, or a different token, also succeeds', async () => {
      const { router, usdc, payer, merchant, recipient, publicClient } =
        await loadFixture(deployFixture);
      const ref = refOf('keyed');
      await mined(
        publicClient,
        await router.write.pay([ref, usdc.address, merchant.account.address, ONE], {
          account: payer.account,
        }),
      );
      await mined(
        publicClient,
        await router.write.pay([ref, usdc.address, recipient.account.address, ONE], {
          account: payer.account,
        }),
      );

      const second = await hre.viem.deployContract('MockUSDC');
      await router.write.setTokenAllowed([second.address, true]);
      await second.write.mint([payer.account.address, 10n * ONE]);
      await second.write.approve([router.address, 10n * ONE], { account: payer.account });
      await mined(
        publicClient,
        await router.write.pay([ref, second.address, merchant.account.address, ONE], {
          account: payer.account,
        }),
      );
    });
  });
});
