import { loadFixture } from '@nomicfoundation/hardhat-network-helpers';
import { expect } from 'chai';
import hre from 'hardhat';
import { parseEther } from 'viem';
import { ONE, addr } from './helpers';

/** The test-only QIEDEX stand-in: a V2-style pool, exact-output buys with a refund. */
async function pool() {
  const [owner, payer] = await hre.viem.getWalletClients();
  const publicClient = await hre.viem.getPublicClient();
  const usdc = await hre.viem.deployContract('MockUSDC');
  const dex = await hre.viem.deployContract('MockQiedexRouter', [usdc.address]);
  // 5,000 QIE against 800 mQUSDC: 0.16 mQUSDC per QIE, like the real pool's price.
  await usdc.write.mint([owner!.account.address, 800n * ONE]);
  await usdc.write.approve([dex.address, 800n * ONE]);
  await dex.write.addLiquidity([800n * ONE], { value: parseEther('5000') });
  return { owner: owner!, payer: payer!, publicClient, usdc, dex };
}
const path = (token: `0x${string}`) => [addr(900), token] as const;
const FAR = 4_000_000_000n;

/** The revert reason string of a call that must fail (the mock uses require strings, like Uniswap V2). */
async function reasonOf(action: () => Promise<unknown>): Promise<string> {
  try {
    await action();
  } catch (error) {
    return error instanceof Error
      ? `${String((error as { details?: string }).details ?? '')}`
      : String(error);
  }
  throw new Error('Expected the call to revert');
}

describe('MockQiedexRouter (the test stand-in for QIEDEX)', () => {
  it('quotes with the Uniswap V2 formula (0.3% LP fee) and buys EXACTLY the amount asked, refunding the rest', async () => {
    const { payer, publicClient, usdc, dex } = await loadFixture(pool);
    const out = 5n * ONE;
    const amountIn = (await dex.read.getAmountsIn([out, path(usdc.address)]))[0] as bigint;
    // x·y = k with fee: in = reserveQie·out·1000 / ((reserveToken − out)·997) + 1
    const expected = (parseEther('5000') * out * 1000n) / ((800n * ONE - out) * 997n) + 1n;
    expect(amountIn).to.equal(expected);

    const before = await publicClient.getBalance({ address: payer.account.address });
    const hash = await dex.write.swapETHForExactTokens(
      [out, path(usdc.address), payer.account.address, FAR],
      {
        value: amountIn + parseEther('1'), // sends 1 QIE too much: it must come back
        account: payer.account,
      },
    );
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    expect(await usdc.read.balanceOf([payer.account.address])).to.equal(out);
    const after = await publicClient.getBalance({ address: payer.account.address });
    const gas = receipt.gasUsed * receipt.effectiveGasPrice;
    expect(before - after).to.equal(amountIn + gas); // paid the quote and the network fee, nothing else
  });

  it('refuses too little QIE, an expired deadline, a wrong path and asking for the whole pool', async () => {
    const { payer, usdc, dex } = await loadFixture(pool);
    const swap = (over: {
      value?: bigint;
      deadline?: bigint;
      p?: readonly [`0x${string}`, `0x${string}`];
      out?: bigint;
    }) =>
      dex.write.swapETHForExactTokens(
        [
          over.out ?? ONE,
          over.p ?? path(usdc.address),
          payer.account.address,
          over.deadline ?? FAR,
        ],
        { value: over.value ?? parseEther('100'), account: payer.account },
      );
    expect(await reasonOf(() => swap({ value: 1n }))).to.include('EXCESSIVE_INPUT_AMOUNT');
    expect(await reasonOf(() => swap({ deadline: 1n }))).to.include('EXPIRED');
    expect(await reasonOf(() => swap({ p: [addr(900), addr(901)] }))).to.include('INVALID_PATH');
    expect(await reasonOf(() => swap({ out: 800n * ONE }))).to.include('INSUFFICIENT_LIQUIDITY');
  });

  it('price impact grows with size: 150 mQUSDC costs well over 15 times the price of 10', async () => {
    const { usdc, dex } = await loadFixture(pool);
    const small = (await dex.read.getAmountIn([10n * ONE])) * 15n; // 150 mQUSDC if the price did not move
    const big = await dex.read.getAmountIn([150n * ONE]);
    expect(big > small).to.equal(true);
    expect(usdc.address).to.match(/^0x/);
  });

  it('exact-input QIE to token: sells exactly msg.value and enforces the minimum received', async () => {
    const { payer, usdc, dex } = await loadFixture(pool);
    const amountIn = parseEther('10');
    const out = await dex.read.getAmountOut([amountIn, parseEther('5000'), 800n * ONE]);
    expect(out).to.equal(
      (amountIn * 997n * 800n * ONE) / (parseEther('5000') * 1000n + amountIn * 997n),
    );
    await dex.write.swapExactETHForTokens([out, path(usdc.address), payer.account.address, FAR], {
      value: amountIn,
      account: payer.account,
    });
    expect(await usdc.read.balanceOf([payer.account.address])).to.equal(out);
    expect(
      await reasonOf(() =>
        dex.write.swapExactETHForTokens(
          [out * 2n, path(usdc.address), payer.account.address, FAR],
          {
            value: amountIn,
            account: payer.account,
          },
        ),
      ),
    ).to.include('INSUFFICIENT_OUTPUT_AMOUNT');
    expect(
      await reasonOf(() =>
        dex.write.swapExactETHForTokens([1n, path(usdc.address), payer.account.address, 1n], {
          value: amountIn,
          account: payer.account,
        }),
      ),
    ).to.include('EXPIRED');
  });

  it('exact-input token to QIE: pulls exactly amountIn after an approval, pays QIE to the recipient, honours the minimum', async () => {
    const { payer, publicClient, usdc, dex } = await loadFixture(pool);
    await usdc.write.mint([payer.account.address, 50n * ONE]);
    const amountIn = 20n * ONE;
    const out = await dex.read.getAmountOut([amountIn, 800n * ONE, parseEther('5000')]);
    // Without an approval the pull fails; with exactly the amount it works.
    const swap = (min: bigint) =>
      dex.write.swapExactTokensForETH(
        [amountIn, min, [usdc.address, addr(900)], payer.account.address, FAR],
        {
          account: payer.account,
        },
      );
    expect(await reasonOf(() => swap(out))).to.not.equal('');
    await usdc.write.approve([dex.address, amountIn], { account: payer.account });
    expect(await reasonOf(() => swap(out * 2n))).to.include('INSUFFICIENT_OUTPUT_AMOUNT');
    expect(
      await reasonOf(() =>
        dex.write.swapExactTokensForETH(
          [amountIn, 1n, [addr(900), usdc.address], payer.account.address, FAR],
          {
            account: payer.account,
          },
        ),
      ),
    ).to.include('INVALID_PATH');
    const before = await publicClient.getBalance({ address: payer.account.address });
    const hash = await swap(out);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    const after = await publicClient.getBalance({ address: payer.account.address });
    expect(await usdc.read.balanceOf([payer.account.address])).to.equal(30n * ONE);
    expect(after - before).to.equal(out - receipt.gasUsed * receipt.effectiveGasPrice);
  });
});
