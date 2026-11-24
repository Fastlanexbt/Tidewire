import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { expect } from 'chai';
import { getAddress } from 'viem';
import {
  ONE,
  ZERO_ADDRESS,
  ZERO_BYTES32,
  addr,
  deployFixture,
  eventsOf,
  mined,
  refOf,
  revertOf,
} from './helpers';

// With a 100 bps (1%) payout fee: 1,000.00 to the recipient costs the sender 1,010.00.
const AMOUNT = 1_000n * ONE;
const FEE = 10n * ONE;

describe('TidewireRouter: payout', () => {
  it('pays the recipient the full amount and charges the fee on top to the sender', async () => {
    const { router, usdc, payer, recipient, treasury, publicClient } =
      await loadFixture(deployFixture);
    await router.write.setFees([50, 100]);
    const payerBefore = await usdc.read.balanceOf([payer.account.address]);
    const ref = refOf('payout-basic');
    const receipt = await mined(
      publicClient,
      await router.write.payout([ref, usdc.address, recipient.account.address, AMOUNT], {
        account: payer.account,
      }),
    );

    expect(await usdc.read.balanceOf([recipient.account.address])).to.equal(AMOUNT);
    expect(await usdc.read.balanceOf([treasury.account.address])).to.equal(FEE);
    expect(payerBefore - (await usdc.read.balanceOf([payer.account.address]))).to.equal(
      AMOUNT + FEE,
    );
    expect(await usdc.read.balanceOf([router.address])).to.equal(0n);

    const events = eventsOf(router.abi, receipt, 'PayoutSettled');
    expect(events).to.have.length(1);
    const args = events[0]!.args;
    expect(args.ref).to.equal(ref);
    expect(getAddress(String(args.sender))).to.equal(getAddress(payer.account.address));
    expect(getAddress(String(args.recipient))).to.equal(getAddress(recipient.account.address));
    expect(getAddress(String(args.token))).to.equal(getAddress(usdc.address));
    expect(args.amount).to.equal(AMOUNT);
    expect(args.fee).to.equal(FEE);
    expect(args.batchRef).to.equal(ZERO_BYTES32);
  });

  it('with the default 0% payout fee makes exactly one transfer', async () => {
    const { router, usdc, payer, recipient, treasury, publicClient } =
      await loadFixture(deployFixture);
    const receipt = await mined(
      publicClient,
      await router.write.payout(
        [refOf('payout-free'), usdc.address, recipient.account.address, AMOUNT],
        { account: payer.account },
      ),
    );
    expect(eventsOf(usdc.abi, receipt, 'Transfer')).to.have.length(1);
    expect(await usdc.read.balanceOf([treasury.account.address])).to.equal(0n);
    expect(eventsOf(router.abi, receipt, 'PayoutSettled')[0]?.args.fee).to.equal(0n);
  });

  it('quotePayout returns the fee and what the sender pays', async () => {
    const { router } = await loadFixture(deployFixture);
    await router.write.setFees([50, 100]);
    const [fee, senderPays] = await router.read.quotePayout([AMOUNT]);
    expect(fee).to.equal(FEE);
    expect(senderPays).to.equal(AMOUNT + FEE);
  });

  it('rejects bad input and a paused router', async () => {
    const { router, usdc, payer, recipient } = await loadFixture(deployFixture);
    const payout = (ref: `0x${string}`, to: `0x${string}`, amount: bigint) =>
      router.write.payout([ref, usdc.address, to, amount], { account: payer.account });
    expect((await revertOf(() => payout(refOf(1), recipient.account.address, 0n))).name).to.equal(
      'ZeroAmount',
    );
    expect(
      (await revertOf(() => payout(ZERO_BYTES32, recipient.account.address, ONE))).name,
    ).to.equal('ZeroRef');
    expect((await revertOf(() => payout(refOf(1), ZERO_ADDRESS, ONE))).name).to.equal(
      'ZeroAddress',
    );
    await router.write.pause();
    expect((await revertOf(() => payout(refOf(1), recipient.account.address, ONE))).name).to.equal(
      'EnforcedPause',
    );
  });

  it('an identical payout from the same sender reverts, but another sender can use the same parameters', async () => {
    const { router, usdc, payer, payer2, recipient, publicClient } =
      await loadFixture(deployFixture);
    const args = [refOf('payout-replay'), usdc.address, recipient.account.address, ONE] as const;
    await mined(publicClient, await router.write.payout([...args], { account: payer.account }));
    const r = await revertOf(() => router.write.payout([...args], { account: payer.account }));
    expect(r.name).to.equal('AlreadySettled');
    // The payout key includes the sender, so a different business is unaffected by a copied ref.
    await mined(publicClient, await router.write.payout([...args], { account: payer2.account }));
  });
});

describe('TidewireRouter: batchPayout', () => {
  const lines = (n: number, amount = ONE) => ({
    refs: Array.from({ length: n }, (_, i) => refOf(`line-${i}`)),
    recipients: Array.from({ length: n }, (_, i) => addr(i)),
    amounts: Array.from({ length: n }, () => amount),
  });

  it('pays every line, takes one fee transfer of the summed fee, and emits N PayoutSettled + 1 BatchSettled', async () => {
    const { router, usdc, payer, treasury, publicClient } = await loadFixture(deployFixture);
    await router.write.setFees([50, 100]);
    const refs = [refOf('b1'), refOf('b2'), refOf('b3')];
    const recipients = [addr(1), addr(2), addr(3)];
    const amounts = [1_000n * ONE, 2_000n * ONE, 3_000n * ONE];
    const batchRef = refOf('batch-basic');
    const payerBefore = await usdc.read.balanceOf([payer.account.address]);

    const receipt = await mined(
      publicClient,
      await router.write.batchPayout([batchRef, usdc.address, refs, recipients, amounts], {
        account: payer.account,
      }),
    );

    for (const [i, to] of recipients.entries()) {
      expect(await usdc.read.balanceOf([to])).to.equal(amounts[i]);
    }
    // fees: 10 + 20 + 30 = 60
    expect(await usdc.read.balanceOf([treasury.account.address])).to.equal(60n * ONE);
    expect(payerBefore - (await usdc.read.balanceOf([payer.account.address]))).to.equal(
      6_000n * ONE + 60n * ONE,
    );
    expect(await usdc.read.balanceOf([router.address])).to.equal(0n);

    // Token transfers: one per line plus exactly ONE to the treasury.
    const transfers = eventsOf(usdc.abi, receipt, 'Transfer');
    expect(transfers).to.have.length(4);
    const toTreasury = transfers.filter(
      (t) => getAddress(String(t.args.to)) === getAddress(treasury.account.address),
    );
    expect(toTreasury).to.have.length(1);
    expect(toTreasury[0]?.args.value).to.equal(60n * ONE);

    const payouts = eventsOf(router.abi, receipt, 'PayoutSettled');
    expect(payouts).to.have.length(3);
    for (const [i, evt] of payouts.entries()) {
      expect(evt.args.ref).to.equal(refs[i]);
      expect(evt.args.batchRef).to.equal(batchRef);
      expect(evt.args.amount).to.equal(amounts[i]);
    }
    const batches = eventsOf(router.abi, receipt, 'BatchSettled');
    expect(batches).to.have.length(1);
    expect(batches[0]!.args.batchRef).to.equal(batchRef);
    expect(getAddress(String(batches[0]!.args.sender))).to.equal(getAddress(payer.account.address));
    expect(getAddress(String(batches[0]!.args.token))).to.equal(getAddress(usdc.address));
    expect(batches[0]!.args.totalAmount).to.equal(6_000n * ONE);
    expect(batches[0]!.args.totalFee).to.equal(60n * ONE);
    expect(batches[0]!.args.count).to.equal(3n);
  });

  it('with a 0% payout fee makes no fee transfer at all', async () => {
    const { router, usdc, payer, treasury, publicClient } = await loadFixture(deployFixture);
    const { refs, recipients, amounts } = lines(3);
    const receipt = await mined(
      publicClient,
      await router.write.batchPayout(
        [refOf('batch-free'), usdc.address, refs, recipients, amounts],
        { account: payer.account },
      ),
    );
    expect(eventsOf(usdc.abi, receipt, 'Transfer')).to.have.length(3);
    expect(await usdc.read.balanceOf([treasury.account.address])).to.equal(0n);
    expect(eventsOf(router.abi, receipt, 'BatchSettled')[0]?.args.totalFee).to.equal(0n);
  });

  describe('reverts', () => {
    it('rejects an empty batch', async () => {
      const { router, usdc, payer } = await loadFixture(deployFixture);
      const r = await revertOf(() =>
        router.write.batchPayout([refOf('e'), usdc.address, [], [], []], {
          account: payer.account,
        }),
      );
      expect(r.name).to.equal('EmptyBatch');
    });

    it('rejects more than 200 lines (BatchTooLarge)', async () => {
      const { router, usdc, payer } = await loadFixture(deployFixture);
      const { refs, recipients, amounts } = lines(201);
      const r = await revertOf(() =>
        router.write.batchPayout([refOf('big'), usdc.address, refs, recipients, amounts], {
          account: payer.account,
        }),
      );
      expect(r.name).to.equal('BatchTooLarge');
      expect(r.args).to.deep.equal([201n]);
    });

    it('rejects mismatched array lengths (refs short, or amounts short)', async () => {
      const { router, usdc, payer } = await loadFixture(deployFixture);
      const { refs, recipients, amounts } = lines(3);
      const refsShort = await revertOf(() =>
        router.write.batchPayout(
          [refOf('m1'), usdc.address, refs.slice(0, 2), recipients, amounts],
          { account: payer.account },
        ),
      );
      expect(refsShort.name).to.equal('LengthMismatch');
      const amountsShort = await revertOf(() =>
        router.write.batchPayout(
          [refOf('m2'), usdc.address, refs, recipients, amounts.slice(0, 2)],
          { account: payer.account },
        ),
      );
      expect(amountsShort.name).to.equal('LengthMismatch');
    });

    it('rejects a zero batchRef and a token that is not allowlisted', async () => {
      const { router, usdc, payer, stranger } = await loadFixture(deployFixture);
      const { refs, recipients, amounts } = lines(2);
      const zeroRef = await revertOf(() =>
        router.write.batchPayout([ZERO_BYTES32, usdc.address, refs, recipients, amounts], {
          account: payer.account,
        }),
      );
      expect(zeroRef.name).to.equal('ZeroRef');
      const notAllowed = await revertOf(() =>
        router.write.batchPayout(
          [refOf('na'), stranger.account.address, refs, recipients, amounts],
          { account: payer.account },
        ),
      );
      expect(notAllowed.name).to.equal('TokenNotAllowed');
    });

    it('rejects a duplicate batchRef from the same sender, but another sender may reuse it', async () => {
      const { router, usdc, payer, payer2, publicClient } = await loadFixture(deployFixture);
      const batchRef = refOf('batch-dup');
      const first = lines(2);
      await mined(
        publicClient,
        await router.write.batchPayout(
          [batchRef, usdc.address, first.refs, first.recipients, first.amounts],
          { account: payer.account },
        ),
      );
      const second = {
        refs: [refOf('other-1'), refOf('other-2')],
        recipients: [addr(10), addr(11)],
        amounts: [ONE, ONE],
      };
      const r = await revertOf(() =>
        router.write.batchPayout(
          [batchRef, usdc.address, second.refs, second.recipients, second.amounts],
          { account: payer.account },
        ),
      );
      expect(r.name).to.equal('AlreadySettled');
      expect(r.args).to.deep.equal([batchRef]);
      // The batch key includes the sender.
      await mined(
        publicClient,
        await router.write.batchPayout(
          [batchRef, usdc.address, second.refs, second.recipients, second.amounts],
          { account: payer2.account },
        ),
      );
    });

    it('a bad line reverts the WHOLE batch: no partial payment, and nothing is consumed', async () => {
      const { router, usdc, payer, treasury, publicClient } = await loadFixture(deployFixture);
      await router.write.setFees([50, 100]);
      const batchRef = refOf('batch-atomic');
      const good = lines(3);
      const bad = { ...good, amounts: [ONE, ONE, 0n] }; // third line has a zero amount
      const balanceBefore = await usdc.read.balanceOf([payer.account.address]);

      const r = await revertOf(() =>
        router.write.batchPayout([batchRef, usdc.address, bad.refs, bad.recipients, bad.amounts], {
          account: payer.account,
        }),
      );
      expect(r.name).to.equal('ZeroAmount');
      expect(await usdc.read.balanceOf([payer.account.address])).to.equal(balanceBefore);
      expect(await usdc.read.balanceOf([addr(0)])).to.equal(0n);
      expect(await usdc.read.balanceOf([treasury.account.address])).to.equal(0n);

      // Neither the batchRef nor the first lines' keys were consumed: the corrected batch succeeds.
      await mined(
        publicClient,
        await router.write.batchPayout(
          [batchRef, usdc.address, good.refs, good.recipients, good.amounts],
          { account: payer.account },
        ),
      );
      expect(await usdc.read.balanceOf([addr(0)])).to.equal(ONE);
    });

    it('rejects bad lines: zero ref, zero recipient, and a duplicate line inside the batch', async () => {
      const { router, usdc, payer } = await loadFixture(deployFixture);
      const send = (refs: `0x${string}`[], recipients: `0x${string}`[], amounts: bigint[]) =>
        router.write.batchPayout([refOf('lines'), usdc.address, refs, recipients, amounts], {
          account: payer.account,
        });
      expect(
        (await revertOf(() => send([refOf('a'), ZERO_BYTES32], [addr(1), addr(2)], [ONE, ONE])))
          .name,
      ).to.equal('ZeroRef');
      expect(
        (await revertOf(() => send([refOf('a'), refOf('b')], [addr(1), ZERO_ADDRESS], [ONE, ONE])))
          .name,
      ).to.equal('ZeroAddress');
      const dup = await revertOf(() =>
        send([refOf('a'), refOf('a')], [addr(1), addr(1)], [ONE, ONE]),
      );
      expect(dup.name).to.equal('AlreadySettled');
      expect(dup.args).to.deep.equal([refOf('a')]);
    });
  });
});
