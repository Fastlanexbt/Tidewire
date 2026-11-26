import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chains, tidewireRouterAbi } from '@tidewire/chain';
import {
  createPayout,
  createPayoutBody,
  createRecipient,
  createRecipientBody,
  reportPayoutTx,
} from '@tidewire/core';
import type { Ctx, PayoutConfig } from '@tidewire/core';
import { createOrgFixture, createVerifiedWallet, makeCtx } from '@tidewire/core/testing';
import type { OrgFixture } from '@tidewire/core/testing';
import type { PrismaClient } from '@tidewire/db';
import { createWalletClient, erc20Abi, getAddress, http } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createChainPort, createClient, createIndexerChain } from '../../src/chain';
import { Indexer } from '../../src/indexer/indexer';

/**
 * The scenario toolbox: deploys the real contracts to the test node, builds an organization with a linked sender
 * wallet and a recipient, and sends payouts the way the web app does (create → approve → payout → report).
 * The keys are Hardhat's public development accounts (#0 deployer, #1 the organization's linked wallet).
 */

const CONTRACT_ARTIFACTS = path.resolve(
  import.meta.dirname,
  '../../../../packages/contracts/artifacts/contracts',
);
const artifact = (file: string) =>
  JSON.parse(readFileSync(path.join(CONTRACT_ARTIFACTS, file), 'utf8')) as {
    abi: never;
    bytecode: Hex;
  };

const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const SENDER_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

export const usd = (n: number): bigint => BigInt(n) * 1_000_000n;

export interface World {
  rpcUrl: string;
  db: PrismaClient;
  router: `0x${string}`;
  token: `0x${string}`;
  deployBlock: bigint;
  sender: ReturnType<typeof createWalletClient> & {
    account: ReturnType<typeof privateKeyToAccount>;
  };
  org: OrgFixture;
  ctx: Ctx;
  config: PayoutConfig;
  recipientId: string;
  recipientAddress: `0x${string}`;
  chain: ReturnType<typeof createClient>;
}

export async function createWorld(rpcUrl: string, db: PrismaClient): Promise<World> {
  const chain = createClient({ CHAIN_ID: 31337, QIE_RPC_URLS: [rpcUrl] });
  const transport = http(rpcUrl);
  const deployer = createWalletClient({
    account: privateKeyToAccount(DEPLOYER_KEY),
    chain: chains[31337],
    transport,
  });
  const sender = createWalletClient({
    account: privateKeyToAccount(SENDER_KEY),
    chain: chains[31337],
    transport,
  });
  const wait = (hash: Hex) => chain.waitForTransactionReceipt({ hash });

  const mock = artifact('test/MockUSDC.sol/MockUSDC.json');
  const tokenReceipt = await wait(
    await deployer.deployContract({ abi: mock.abi, bytecode: mock.bytecode, args: [] }),
  );
  const token = getAddress(tokenReceipt.contractAddress as string);
  const router = artifact('TidewireRouter.sol/TidewireRouter.json');
  const routerReceipt = await wait(
    await deployer.deployContract({
      abi: router.abi,
      bytecode: router.bytecode,
      args: [deployer.account.address, deployer.account.address, 50, 0],
    }),
  );
  const routerAddress = getAddress(routerReceipt.contractAddress as string);
  await wait(
    await deployer.writeContract({
      address: routerAddress,
      abi: tidewireRouterAbi,
      functionName: 'setTokenAllowed',
      args: [token, true],
    }),
  );
  // The sender holds 100,000.00 and lets the router move it (the web app approves the exact amount each time).
  await wait(
    await deployer.writeContract({
      address: token,
      abi: [
        {
          type: 'function',
          name: 'mint',
          stateMutability: 'nonpayable',
          inputs: [
            { name: 'to', type: 'address' },
            { name: 'amount', type: 'uint256' },
          ],
          outputs: [],
        },
      ],
      functionName: 'mint',
      args: [sender.account.address, usd(100_000)],
    }),
  );
  await wait(
    await sender.writeContract({
      address: token,
      abi: erc20Abi,
      functionName: 'approve',
      args: [routerAddress, usd(100_000)],
    }),
  );

  const org = await createOrgFixture(db);
  await createVerifiedWallet(db, org.orgId, sender.account.address, 31337);
  const ctx = makeCtx(
    db,
    { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER', emailVerified: true },
    org.orgId,
  ).ctx;
  const recipientAddress = getAddress('0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC');
  const recipient = await createRecipient(
    ctx,
    31337,
    createRecipientBody.parse({
      type: 'BUSINESS',
      name: 'E2E Recipient',
      walletAddress: recipientAddress,
    }),
  );

  return {
    rpcUrl,
    db,
    router: routerAddress,
    token,
    deployBlock: routerReceipt.blockNumber,
    sender,
    org,
    ctx,
    config: {
      chainId: 31337,
      router: routerAddress,
      token: { address: token, symbol: 'mQUSDC', decimals: 6 },
      payoutFeeBps: 0,
      collectionFeeBps: 50,
    },
    recipientId: recipient.id,
    recipientAddress,
    chain,
  };
}

/** Creates a payout record exactly as the web app does (AWAITING_FUNDING, with its ref). */
export async function newPayout(world: World, amount: string) {
  const { payment, tx } = await createPayout(
    world.ctx,
    createPayoutBody.parse({ recipientId: world.recipientId, amount }),
    world.config,
  );
  return { id: payment.id, ref: tx.ref as Hex, amountUnits: tx.amountUnits };
}

/** The wallet call `router.payout(ref, token, recipient, amount)`; resolves with the transaction hash once mined. */
export async function sendPayout(world: World, ref: Hex, amountUnits: bigint): Promise<Hex> {
  const hash = await world.sender.writeContract({
    address: world.router,
    abi: tidewireRouterAbi,
    functionName: 'payout',
    args: [ref, world.token, world.recipientAddress, amountUnits],
  });
  await world.chain.waitForTransactionReceipt({ hash });
  return hash;
}

/** POST /payments/{id}/submitted. */
export const report = (world: World, paymentId: string, txHash: Hex) =>
  reportPayoutTx(world.ctx, paymentId, txHash);

export function newIndexer(
  world: World,
  over: { maxRange?: number; onEvent?: () => void; ctx?: Ctx; bulkBatchLines?: boolean } = {},
): Indexer {
  const base = makeCtx(world.db, { kind: 'indexer' });
  const indexer = new Indexer(
    {
      chainId: 31337,
      routers: [{ address: world.router, startBlock: world.deployBlock }],
      confirmations: 3,
      maxRange: over.maxRange ?? 2000,
      pollMs: 400,
      bulkBatchLines: over.bulkBatchLines,
    },
    {
      db: world.db,
      chain: createIndexerChain(world.chain),
      ctx: { ...(over.ctx ?? base.ctx), chain: createChainPort(world.chain) },
      log: (message, fields) => {
        if (process.env.E2E_DEBUG) console.log(message, JSON.stringify(fields ?? {}));
        if (message === 'indexer.event') over.onEvent?.();
      },
    },
  );
  if (process.env.E2E_DEBUG) {
    const original = indexer.tick.bind(indexer);
    indexer.tick = async () => {
      try {
        const r = await original();
        appendFileSync(
          process.env.E2E_DEBUG!,
          `tick head=${r.head} cursor=${r.lastBlock} applied=${r.eventsApplied}\n`,
        );
        return r;
      } catch (e) {
        appendFileSync(process.env.E2E_DEBUG!, `tick FAILED ${String(e).slice(0, 300)}\n`);
        throw e;
      }
    };
  }
  return indexer;
}

export async function waitFor<T>(
  what: string,
  read: () => Promise<T | null | undefined | false>,
  timeoutMs = 30_000,
  everyMs = 250,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline)
      throw new Error(`Timed out after ${timeoutMs} ms waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

/** Counts that must not change when a block range is read twice. */
export async function footprint(db: PrismaClient, orgId: string) {
  const payments = await db.payment.findMany({
    where: { organizationId: orgId },
    select: { id: true, ref: true, status: true },
  });
  const ids = payments.map((p) => p.id);
  return {
    statuses: Object.fromEntries(payments.map((p) => [p.id, p.status])),
    chainEvents: await db.chainEvent.count({ where: { ref: { in: payments.map((p) => p.ref) } } }),
    ledgerTransactions: await db.ledgerTransaction.count({ where: { paymentId: { in: ids } } }),
    ledgerEntries: await db.ledgerEntry.count({
      where: { transaction: { paymentId: { in: ids } } },
    }),
    paymentEvents: await db.paymentEvent.count({ where: { paymentId: { in: ids } } }),
  };
}
