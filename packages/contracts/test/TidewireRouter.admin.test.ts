import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { expect } from 'chai';
import hre from 'hardhat';
import { getAddress } from 'viem';
import { ONE, ZERO_ADDRESS, deployFixture, eventsOf, mined, refOf, revertOf } from './helpers';

describe('TidewireRouter: deployment', () => {
  it('sets the owner, fee recipient, fees and constants', async () => {
    const { router, owner, treasury } = await loadFixture(deployFixture);
    expect(getAddress(await router.read.owner())).to.equal(getAddress(owner.account.address));
    expect(getAddress(await router.read.feeRecipient())).to.equal(
      getAddress(treasury.account.address),
    );
    expect(await router.read.collectionFeeBps()).to.equal(50);
    expect(await router.read.payoutFeeBps()).to.equal(0);
    expect(await router.read.MAX_FEE_BPS()).to.equal(100);
    expect(await router.read.BPS_DENOMINATOR()).to.equal(10_000);
    expect(await router.read.MAX_BATCH_SIZE()).to.equal(200n);
    expect(await router.read.paused()).to.equal(false);
  });

  it('emits FeesUpdated and FeeRecipientUpdated from the constructor', async () => {
    const { router, treasury, publicClient } = await loadFixture(deployFixture);
    const fees = await publicClient.getContractEvents({
      address: router.address,
      abi: router.abi,
      eventName: 'FeesUpdated',
      fromBlock: 0n,
    });
    expect(fees[0]?.args).to.deep.equal({ collectionFeeBps: 50, payoutFeeBps: 0 });
    const recipient = await publicClient.getContractEvents({
      address: router.address,
      abi: router.abi,
      eventName: 'FeeRecipientUpdated',
      fromBlock: 0n,
    });
    expect(getAddress(String(recipient[0]?.args?.feeRecipient))).to.equal(
      getAddress(treasury.account.address),
    );
  });

  it('reverts when the collection fee exceeds 100 bps', async () => {
    const { owner, treasury } = await loadFixture(deployFixture);
    const r = await revertOf(() =>
      hre.viem.deployContract('TidewireRouter', [
        owner.account.address,
        treasury.account.address,
        101,
        0,
      ]),
    );
    expect(r.name).to.equal('FeeTooHigh');
    expect(r.args).to.deep.equal([101]);
  });

  it('reverts when the payout fee exceeds 100 bps', async () => {
    const { owner, treasury } = await loadFixture(deployFixture);
    const r = await revertOf(() =>
      hre.viem.deployContract('TidewireRouter', [
        owner.account.address,
        treasury.account.address,
        0,
        101,
      ]),
    );
    expect(r.name).to.equal('FeeTooHigh');
    expect(r.args).to.deep.equal([101]);
  });

  it('accepts the 100 bps cap exactly', async () => {
    const { owner, treasury } = await loadFixture(deployFixture);
    const r = await hre.viem.deployContract('TidewireRouter', [
      owner.account.address,
      treasury.account.address,
      100,
      100,
    ]);
    expect(await r.read.collectionFeeBps()).to.equal(100);
    expect(await r.read.payoutFeeBps()).to.equal(100);
  });

  it('reverts on a zero fee recipient', async () => {
    const { owner } = await loadFixture(deployFixture);
    const r = await revertOf(() =>
      hre.viem.deployContract('TidewireRouter', [owner.account.address, ZERO_ADDRESS, 50, 0]),
    );
    expect(r.name).to.equal('ZeroAddress');
  });

  it('reverts on a zero initial owner (OpenZeppelin Ownable)', async () => {
    const { treasury } = await loadFixture(deployFixture);
    const r = await revertOf(() =>
      hre.viem.deployContract('TidewireRouter', [ZERO_ADDRESS, treasury.account.address, 50, 0]),
    );
    expect(r.name).to.equal('OwnableInvalidOwner');
  });
});

describe('TidewireRouter: admin', () => {
  it('only the owner can call each admin function', async () => {
    const { router, usdc, stranger, merchant } = await loadFixture(deployFixture);
    const attempts: [string, () => Promise<unknown>][] = [
      ['setFees', () => router.write.setFees([10, 10], { account: stranger.account })],
      [
        'setTokenAllowed',
        () => router.write.setTokenAllowed([usdc.address, false], { account: stranger.account }),
      ],
      [
        'setFeeRecipient',
        () =>
          router.write.setFeeRecipient([merchant.account.address], { account: stranger.account }),
      ],
      ['pause', () => router.write.pause({ account: stranger.account })],
      ['unpause', () => router.write.unpause({ account: stranger.account })],
      [
        'rescueTokens',
        () =>
          router.write.rescueTokens([usdc.address, merchant.account.address, 1n], {
            account: stranger.account,
          }),
      ],
    ];
    for (const [name, attempt] of attempts) {
      const r = await revertOf(attempt);
      expect(r.name, name).to.equal('OwnableUnauthorizedAccount');
      expect(r.args, name).to.deep.equal([getAddress(stranger.account.address)]);
    }
  });

  it('setFees updates both fees and emits FeesUpdated', async () => {
    const { router, publicClient } = await loadFixture(deployFixture);
    const receipt = await mined(publicClient, await router.write.setFees([75, 25]));
    expect(await router.read.collectionFeeBps()).to.equal(75);
    expect(await router.read.payoutFeeBps()).to.equal(25);
    expect(eventsOf(router.abi, receipt, 'FeesUpdated')[0]?.args).to.deep.equal({
      collectionFeeBps: 75,
      payoutFeeBps: 25,
    });
  });

  it('setFees rejects anything above the 100 bps cap and accepts the cap itself', async () => {
    const { router } = await loadFixture(deployFixture);
    for (const fees of [
      [101, 0],
      [0, 101],
    ] as const) {
      const r = await revertOf(() => router.write.setFees([...fees]));
      expect(r.name).to.equal('FeeTooHigh');
      expect(r.args).to.deep.equal([101]);
    }
    await router.write.setFees([100, 100]);
    expect(await router.read.collectionFeeBps()).to.equal(100);
  });

  it('setTokenAllowed toggles the allowlist, emits TokenAllowed and rejects the zero address', async () => {
    const { router, usdc, publicClient } = await loadFixture(deployFixture);
    expect(await router.read.allowedTokens([usdc.address])).to.equal(true);
    const receipt = await mined(
      publicClient,
      await router.write.setTokenAllowed([usdc.address, false]),
    );
    expect(await router.read.allowedTokens([usdc.address])).to.equal(false);
    const evt = eventsOf(router.abi, receipt, 'TokenAllowed')[0];
    expect(evt?.args.allowed).to.equal(false);
    expect(
      (await revertOf(() => router.write.setTokenAllowed([ZERO_ADDRESS, true]))).name,
    ).to.equal('ZeroAddress');
  });

  it('setFeeRecipient changes the treasury, emits the event and rejects the zero address', async () => {
    const { router, merchant, publicClient } = await loadFixture(deployFixture);
    const receipt = await mined(
      publicClient,
      await router.write.setFeeRecipient([merchant.account.address]),
    );
    expect(getAddress(await router.read.feeRecipient())).to.equal(
      getAddress(merchant.account.address),
    );
    expect(
      getAddress(
        String(eventsOf(router.abi, receipt, 'FeeRecipientUpdated')[0]?.args.feeRecipient),
      ),
    ).to.equal(getAddress(merchant.account.address));
    expect((await revertOf(() => router.write.setFeeRecipient([ZERO_ADDRESS]))).name).to.equal(
      'ZeroAddress',
    );
  });

  it('rescueTokens recovers tokens sent by mistake and emits TokensRescued', async () => {
    const { router, usdc, merchant, publicClient } = await loadFixture(deployFixture);
    await usdc.write.mint([router.address, 5n * ONE]); // someone sends tokens to the router by mistake
    const receipt = await mined(
      publicClient,
      await router.write.rescueTokens([usdc.address, merchant.account.address, 5n * ONE]),
    );
    expect(await usdc.read.balanceOf([router.address])).to.equal(0n);
    expect(await usdc.read.balanceOf([merchant.account.address])).to.equal(5n * ONE);
    expect(eventsOf(router.abi, receipt, 'TokensRescued')[0]?.args.amount).to.equal(5n * ONE);
  });

  it('rescueTokens rejects the zero address as destination', async () => {
    const { router, usdc } = await loadFixture(deployFixture);
    expect(
      (await revertOf(() => router.write.rescueTokens([usdc.address, ZERO_ADDRESS, 1n]))).name,
    ).to.equal('ZeroAddress');
  });

  it('pause blocks pay, payout and batchPayout until unpause', async () => {
    const { router, usdc, payer, merchant, publicClient } = await loadFixture(deployFixture);
    await router.write.pause();
    expect(await router.read.paused()).to.equal(true);
    const calls: [string, () => Promise<unknown>][] = [
      [
        'pay',
        () =>
          router.write.pay([refOf(1), usdc.address, merchant.account.address, ONE], {
            account: payer.account,
          }),
      ],
      [
        'payout',
        () =>
          router.write.payout([refOf(2), usdc.address, merchant.account.address, ONE], {
            account: payer.account,
          }),
      ],
      [
        'batchPayout',
        () =>
          router.write.batchPayout(
            [refOf(3), usdc.address, [refOf(4)], [merchant.account.address], [ONE]],
            {
              account: payer.account,
            },
          ),
      ],
    ];
    for (const [name, call] of calls)
      expect((await revertOf(call)).name, name).to.equal('EnforcedPause');

    await router.write.unpause();
    expect(await router.read.paused()).to.equal(false);
    await mined(
      publicClient,
      await router.write.pay([refOf(1), usdc.address, merchant.account.address, ONE], {
        account: payer.account,
      }),
    );
    // unpausing twice is an OpenZeppelin ExpectedPause revert
    expect((await revertOf(() => router.write.unpause())).name).to.equal('ExpectedPause');
  });

  it('ownership moves in two steps (Ownable2Step)', async () => {
    const { router, owner, newOwner, stranger } = await loadFixture(deployFixture);
    await router.write.transferOwnership([newOwner.account.address]);
    // Nothing changes until the new owner accepts.
    expect(getAddress(await router.read.owner())).to.equal(getAddress(owner.account.address));
    expect(getAddress(await router.read.pendingOwner())).to.equal(
      getAddress(newOwner.account.address),
    );
    // Only the pending owner can accept.
    expect(
      (await revertOf(() => router.write.acceptOwnership({ account: stranger.account }))).name,
    ).to.equal('OwnableUnauthorizedAccount');
    await router.write.acceptOwnership({ account: newOwner.account });
    expect(getAddress(await router.read.owner())).to.equal(getAddress(newOwner.account.address));
    // The old owner has lost its powers; the new one has them.
    expect(
      (await revertOf(() => router.write.setFees([1, 1], { account: owner.account }))).name,
    ).to.equal('OwnableUnauthorizedAccount');
    await router.write.setFees([1, 1], { account: newOwner.account });
    expect(await router.read.collectionFeeBps()).to.equal(1);
  });
});
