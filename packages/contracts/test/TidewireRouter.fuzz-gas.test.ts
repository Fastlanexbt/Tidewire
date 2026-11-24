import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { expect } from 'chai';
import { ONE, addr, deployFixture, mined, refOf, seededRandom } from './helpers';

/** Block gas limit measured on QIE Mainnet (docs/feasibility/): 4,294,967,295. */
const QIE_BLOCK_GAS_LIMIT = 4_294_967_295n;

// A fixed seed makes any failure reproducible; change it to explore other inputs.
const SEED = 20_261_124;
const ITERATIONS = 200;

describe(`TidewireRouter: randomized (seed ${SEED}, ${ITERATIONS} iterations)`, () => {
  it('quotes equal floor(a*bps/10000) and balances are conserved for pay and payout', async () => {
    const { router, usdc, payer, merchant, treasury, publicClient } =
      await loadFixture(deployFixture);
    const rand = seededRandom(SEED);

    for (let i = 0; i < ITERATIONS; i++) {
      const amount = BigInt(Math.floor(rand() * 1e12)) + 1n; // 1 … 10^12
      const collectionBps = Math.floor(rand() * 101); // 0 … 100
      const payoutBps = Math.floor(rand() * 101);
      await router.write.setFees([collectionBps, payoutBps]);

      const collectionFee = (amount * BigInt(collectionBps)) / 10_000n;
      const payoutFee = (amount * BigInt(payoutBps)) / 10_000n;

      const [qFee, qMerchantReceives] = await router.read.quoteCollection([amount]);
      expect(qFee, `quoteCollection fee #${i}`).to.equal(collectionFee);
      expect(qMerchantReceives, `quoteCollection net #${i}`).to.equal(amount - collectionFee);
      const [qpFee, qSenderPays] = await router.read.quotePayout([amount]);
      expect(qpFee, `quotePayout fee #${i}`).to.equal(payoutFee);
      expect(qSenderPays, `quotePayout total #${i}`).to.equal(amount + payoutFee);

      // pay: payerΔ == merchantΔ + treasuryΔ
      const before = {
        payer: await usdc.read.balanceOf([payer.account.address]),
        merchant: await usdc.read.balanceOf([merchant.account.address]),
        treasury: await usdc.read.balanceOf([treasury.account.address]),
      };
      await mined(
        publicClient,
        await router.write.pay(
          [refOf(`fuzz-pay-${i}`), usdc.address, merchant.account.address, amount],
          { account: payer.account },
        ),
      );
      const payerDelta = before.payer - (await usdc.read.balanceOf([payer.account.address]));
      const merchantDelta =
        (await usdc.read.balanceOf([merchant.account.address])) - before.merchant;
      const treasuryDelta =
        (await usdc.read.balanceOf([treasury.account.address])) - before.treasury;
      expect(payerDelta, `pay conservation #${i}`).to.equal(merchantDelta + treasuryDelta);
      expect(merchantDelta, `pay merchant #${i}`).to.equal(amount - collectionFee);
      expect(treasuryDelta, `pay treasury #${i}`).to.equal(collectionFee);

      // payout: senderΔ == recipientΔ + treasuryΔ, recipient gets the full amount
      const recipient = addr(i);
      const beforeOut = {
        sender: await usdc.read.balanceOf([payer.account.address]),
        treasury: await usdc.read.balanceOf([treasury.account.address]),
      };
      await mined(
        publicClient,
        await router.write.payout([refOf(`fuzz-payout-${i}`), usdc.address, recipient, amount], {
          account: payer.account,
        }),
      );
      const senderDelta = beforeOut.sender - (await usdc.read.balanceOf([payer.account.address]));
      const recipientDelta = await usdc.read.balanceOf([recipient]);
      const treasuryOutDelta =
        (await usdc.read.balanceOf([treasury.account.address])) - beforeOut.treasury;
      expect(senderDelta, `payout conservation #${i}`).to.equal(recipientDelta + treasuryOutDelta);
      expect(recipientDelta, `payout recipient #${i}`).to.equal(amount);
      expect(treasuryOutDelta, `payout treasury #${i}`).to.equal(payoutFee);

      expect(await usdc.read.balanceOf([router.address]), `router balance #${i}`).to.equal(0n);
    }
  });
});

describe('TidewireRouter: gas snapshot', () => {
  it('logs gas for pay, payout and batchPayout(10/50/200); batch(200) fits the QIE block gas limit', async () => {
    const { router, usdc, payer, merchant, recipient, publicClient } =
      await loadFixture(deployFixture);
    const rows: { call: string; gas: bigint }[] = [];

    const payReceipt = await mined(
      publicClient,
      await router.write.pay(
        [refOf('gas-pay'), usdc.address, merchant.account.address, 1_250_500_000n],
        { account: payer.account },
      ),
    );
    rows.push({ call: 'pay()', gas: payReceipt.gasUsed });

    const payoutReceipt = await mined(
      publicClient,
      await router.write.payout(
        [refOf('gas-payout'), usdc.address, recipient.account.address, 450_000_000n],
        { account: payer.account },
      ),
    );
    rows.push({ call: 'payout()', gas: payoutReceipt.gasUsed });

    for (const n of [10, 50, 200]) {
      const refs = Array.from({ length: n }, (_, i) => refOf(`gas-${n}-${i}`));
      const recipients = Array.from({ length: n }, (_, i) => addr(1_000 * n + i)); // fresh addresses: realistic first-time storage writes
      const amounts = Array.from({ length: n }, (_, i) => BigInt(i + 1) * ONE);
      const receipt = await mined(
        publicClient,
        await router.write.batchPayout(
          [refOf(`gas-batch-${n}`), usdc.address, refs, recipients, amounts],
          { account: payer.account },
        ),
      );
      rows.push({ call: `batchPayout(${n})`, gas: receipt.gasUsed });
      expect(
        receipt.gasUsed < QIE_BLOCK_GAS_LIMIT,
        `batchPayout(${n}) must fit the QIE block gas limit`,
      ).to.equal(true);
    }

    const share = (g: bigint) => `${Number((g * 10_000n) / QIE_BLOCK_GAS_LIMIT) / 100}%`;
    console.log('\n      GAS SNAPSHOT (local Hardhat, optimizer 200, paris)');
    for (const r of rows) {
      console.log(
        `      ${r.call.padEnd(18)} ${r.gas.toString().padStart(11)} gas   (${share(r.gas)} of the QIE block gas limit)`,
      );
    }
    expect(rows.every((r) => r.gas > 0n)).to.equal(true);
  });
});
