import { readFileSync } from 'node:fs';
import path from 'node:path';
import { tidewireRouterAbi } from '@tidewire/chain';
import {
  createIntent,
  createLink,
  createLinkBody,
  getPublicPaymentStatus,
  parseQuote,
  parseSwapBuild,
  planPayWithQie,
  reportPublicTx,
} from '@tidewire/core';
import type { VerifiedList } from '@tidewire/core';
import { makeCtx } from '@tidewire/core/testing';
import { createTestDb } from '@tidewire/db/testing';
import type { PrismaClient } from '@tidewire/db';
import {
  createWalletClient,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  http,
  parseAbi,
  parseEther,
} from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { Indexer } from '../../src/indexer/indexer';
import { createWorld, newIndexer, usd, waitFor } from './world';
import type { World } from './world';

/**
 * M8b END-TO-END on the local node: a payer who holds QIE but no QUSDC buys EXACTLY the missing QUSDC from a mock QIEDEX
 * pair (a real constant-product contract), then pays with the normal approve + pay(); the real indexer completes the
 * payment and the merchant receives the invoice amount (less Tidewire's collection fee). The QIEDEX "API" here is an
 * in-process stand-in that answers with the same shapes as the real one, computed from the pool's reserves.
 */

const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const PAYER_KEY = '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6'; // Hardhat #3 (public dev key)
const ARTIFACT = path.resolve(
  import.meta.dirname,
  '../../../../packages/contracts/artifacts/contracts/test/MockQiedexRouter.sol/MockQiedexRouter.json',
);
const NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const WQIE = '0x0087904D95BEe9E5F24dc8852804b547981A9139' as const;
const dexAbi = parseAbi([
  'function reserveQie() view returns (uint256)',
  'function reserveToken() view returns (uint256)',
  'function addLiquidity(uint256 tokenAmount) payable',
  'function swapETHForExactTokens(uint256 amountOut, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
]);
const mintAbi = parseAbi(['function mint(address to, uint256 amount)']);

let db: PrismaClient;
let world: World;
let live: Indexer;
let dexRouter: Hex;
let payer: ReturnType<typeof createWalletClient> & {
  account: ReturnType<typeof privateKeyToAccount>;
};

beforeAll(async () => {
  db = createTestDb();
  world = await createWorld(inject('rpcUrl'), db);
  live = newIndexer(world);
  live.start();
  const transport = http(inject('rpcUrl'));
  const chain = world.sender.chain;
  const deployer = createWalletClient({
    account: privateKeyToAccount(DEPLOYER_KEY),
    chain,
    transport,
  });
  payer = createWalletClient({
    account: privateKeyToAccount(PAYER_KEY),
    chain,
    transport,
  }) as typeof payer;

  const artifact = JSON.parse(readFileSync(ARTIFACT, 'utf8')) as { abi: never; bytecode: Hex };
  const wait = (hash: Hex) => world.chain.waitForTransactionReceipt({ hash });
  const deployed = await wait(
    await deployer.deployContract({
      abi: artifact.abi,
      bytecode: artifact.bytecode,
      args: [world.token],
    }),
  );
  dexRouter = getAddress(deployed.contractAddress as string);
  // 5,000 QIE against 800 mQUSDC: 0.16 per QIE and about 23 mQUSDC at 3% price impact.
  await wait(
    await deployer.writeContract({
      address: world.token,
      abi: mintAbi,
      functionName: 'mint',
      args: [deployer.account.address, usd(800)],
    }),
  );
  await wait(
    await deployer.writeContract({
      address: world.token,
      abi: erc20Abi,
      functionName: 'approve',
      args: [dexRouter, usd(800)],
    }),
  );
  await wait(
    await deployer.writeContract({
      address: dexRouter,
      abi: dexAbi,
      functionName: 'addLiquidity',
      args: [usd(800)],
      value: parseEther('5000'),
    }),
  );
  // The merchant receives at the organization's wallet: make it the receiving wallet.
  await db.wallet.updateMany({
    where: { organizationId: world.org.orgId },
    data: { isReceiving: true },
  });
});
afterAll(async () => {
  await live.stop();
  await db.$disconnect();
});

/** The in-process QIEDEX: same response shapes as the real API, computed from the mock pair's reserves. */
function fakeQiedex(list?: VerifiedList) {
  const reserves = async () => ({
    qie: await world.chain.readContract({
      address: dexRouter,
      abi: dexAbi,
      functionName: 'reserveQie',
    }),
    token: await world.chain.readContract({
      address: dexRouter,
      abi: dexAbi,
      functionName: 'reserveToken',
    }),
  });
  const quoteJson = async (out: bigint, slippageBps = 100n) => {
    const r = await reserves();
    const amountIn = (r.qie * out * 1000n) / ((r.token - out) * 997n) + 1n;
    const maxIn = (amountIn * (10_000n + slippageBps)) / 10_000n;
    const impact = (Number(out) / Number(r.token - out)) * 100;
    return {
      tradeType: 'exactOut',
      method: 'swapETHForExactTokens',
      router: dexRouter,
      spender: null,
      requiresConfirmation: false,
      warnings: [],
      tokenIn: { address: NATIVE, symbol: 'QIE', decimals: 18, status: 'verified', isNative: true },
      tokenOut: {
        address: world.token.toLowerCase(),
        symbol: 'mQUSDC',
        decimals: 6,
        status: 'verified',
        isNative: false,
      },
      amountIn: amountIn.toString(),
      amountOut: out.toString(),
      minAmountOut: out.toString(),
      maxAmountIn: maxIn.toString(),
      slippageBps: Number(slippageBps),
      path: [WQIE, world.token],
      priceImpactPct: impact,
      totalCostPct: impact + 0.3,
      sizeGuidance: { maxUsdFor3PctImpact: (0.03 * Number(r.token)) / 1.03 / 1e6 },
      quotedAt: Math.floor(Date.now() / 1000),
      _maxIn: maxIn,
    };
  };
  return {
    verifiedTokens: async () =>
      list ?? {
        tokens: [
          { chainId: 31337, address: world.token.toLowerCase(), symbol: 'mQUSDC', decimals: 6 },
        ],
      },
    quote: async (p: { amountOut?: bigint }) => parseQuote(await quoteJson(p.amountOut as bigint)),
    swap: async (p: {
      amountOut?: bigint;
      recipient: string;
      deadline?: number;
      slippageBps?: number;
    }) => {
      const { _maxIn, ...q } = await quoteJson(p.amountOut as bigint, BigInt(p.slippageBps ?? 100));
      const deadline = Math.floor(Date.now() / 1000) + (p.deadline ?? 600);
      const data = encodeFunctionData({
        abi: dexAbi,
        functionName: 'swapETHForExactTokens',
        args: [
          p.amountOut as bigint,
          [WQIE, world.token],
          getAddress(p.recipient),
          BigInt(deadline),
        ],
      });
      return parseSwapBuild({
        ...q,
        recipient: p.recipient,
        deadline,
        tx: {
          to: dexRouter,
          data,
          value: `0x${_maxIn.toString(16)}`,
          chainId: 31337,
          from: p.recipient,
        },
        approval: null,
      });
    },
  };
}

const planFor = (amountOut: bigint, list?: VerifiedList) =>
  planPayWithQie(fakeQiedex(list), {
    amountOutUnits: amountOut,
    payer: payer.account.address,
    chainId: 31337,
    token: { address: world.token },
    router: dexRouter,
    nowSeconds: Math.floor(Date.now() / 1000),
  });

describe('(i) Pay with QIE: swap exactly the shortfall, then the normal pay()', () => {
  it('QIE in, EXACTLY the invoice amount of QUSDC out, then approve + pay: the indexer completes it', async () => {
    const wait = (hash: Hex) => world.chain.waitForTransactionReceipt({ hash });
    const AMOUNT = usd(12);

    // A single-use payment link for 12.00, and the payer's intent for it (the payer starts with QIE and NO QUSDC).
    const link = await createLink(
      world.ctx,
      createLinkBody.parse({ title: 'Pay with QIE e2e', amount: '12.00', singleUse: true }),
    );
    const publicCtx = makeCtx(db, { kind: 'public' }).ctx;
    const intent = await createIntent(publicCtx, { kind: 'link', slug: link.slug }, world.config);
    expect(
      await world.chain.readContract({
        address: world.token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [payer.account.address],
      }),
    ).toBe(0n);

    // Step 1: the plan, then the swap (the unsigned transaction QIEDEX built, signed by the payer).
    const plan = await planFor(AMOUNT);
    expect(plan.available).toBe(true);
    if (!plan.available) return;
    expect(plan.amountOutUnits).toBe(AMOUNT.toString());
    expect(plan.priceImpactBps).toBeLessThan(300);
    const qieBefore = await world.chain.getBalance({ address: payer.account.address });
    const swapHash = await payer.sendTransaction({
      to: plan.tx.to as Hex,
      data: plan.tx.data as Hex,
      value: BigInt(plan.tx.valueWei),
      chain: payer.chain,
    });
    const swapReceipt = await wait(swapHash);
    expect(swapReceipt.status).toBe('success');
    const qieSpent =
      qieBefore -
      (await world.chain.getBalance({ address: payer.account.address })) -
      swapReceipt.gasUsed * swapReceipt.effectiveGasPrice;
    expect(qieSpent).toBe(BigInt(plan.amountInWei)); // exactly the quote; the unspent part of the maximum came back
    expect(qieSpent <= BigInt(plan.maxAmountInWei)).toBe(true);
    expect(
      await world.chain.readContract({
        address: world.token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [payer.account.address],
      }),
    ).toBe(AMOUNT); // EXACTLY 12.00

    // Step 2: the normal flow: approve exactly the amount, then pay().
    const merchantBefore = await world.chain.readContract({
      address: world.token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [intent.merchant as Hex],
    });
    await wait(
      await payer.writeContract({
        address: world.token,
        abi: erc20Abi,
        functionName: 'approve',
        args: [world.router, AMOUNT],
        chain: payer.chain,
      }),
    );
    const payHash = await payer.writeContract({
      address: world.router,
      abi: tidewireRouterAbi,
      functionName: 'pay',
      args: [intent.ref as Hex, world.token, intent.merchant as Hex, AMOUNT],
      chain: payer.chain,
    });
    await wait(payHash);
    await reportPublicTx(publicCtx, intent.paymentId, { ref: intent.ref, txHash: payHash });
    await waitFor(
      'the payment COMPLETED by the indexer',
      async () =>
        (await getPublicPaymentStatus(db, intent.paymentId, intent.ref)).status === 'COMPLETED'
          ? true
          : null,
      120_000,
    );

    // The payer paid exactly 12.00 in total (nothing left over); the merchant got 12.00 less the 0.50% collection fee.
    expect(
      await world.chain.readContract({
        address: world.token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [payer.account.address],
      }),
    ).toBe(0n);
    expect(
      await world.chain.readContract({
        address: world.token,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [payer.account.address, world.router],
      }),
    ).toBe(0n);
    const merchantAfter = await world.chain.readContract({
      address: world.token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [intent.merchant as Hex],
    });
    expect(merchantAfter - merchantBefore).toBe(AMOUNT - (AMOUNT * 50n) / 10_000n);
    expect((await db.paymentLink.findUniqueOrThrow({ where: { id: link.id } })).status).toBe(
      'PAID',
    );
    console.log(
      `(i) swap ${BigInt(plan.amountInWei) / 10n ** 14n} (1e-4 QIE) for exactly 12.00 mQUSDC at ${plan.priceImpactBps / 100}% impact, then paid: merchant +${(merchantAfter - merchantBefore).toString()} units`,
    );
  });

  it('a swap above 3% price impact is refused with the "pay in QUSDC" message, and builds no transaction', async () => {
    const plan = await planFor(usd(40)); // the pool holds 800: 40 is about 5% impact
    expect(plan).toMatchObject({ available: false, reason: 'price_impact' });
    expect(plan.available === false && plan.message).toMatch(
      /up to about \$2\d right now because QIE liquidity is limited\. Pay in QUSDC/,
    );
  });

  it('a token that is not on the verified list is refused before any quote', async () => {
    const plan = await planFor(usd(5), { tokens: [] });
    expect(plan).toMatchObject({ available: false, reason: 'token_unverified' });
  });
});
