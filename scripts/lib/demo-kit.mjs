// Helpers shared by the two demo-video journeys. LOCAL CHAIN ONLY: wallets are the unlocked Hardhat accounts behind the
// test-only provider in browser-kit.mjs, so there is no wallet popup to click; set STOP_AT_WALLET=1 to stop right
// before the payment is sent (the point where a real wallet would ask for confirmation). Nothing here touches mainnet.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { BASE, RPC, sleep } from './browser-kit.mjs';

const require = createRequire(path.resolve('apps/web/package.json'));
const { createPublicClient, createWalletClient, getAddress, http, parseUnits } = require('viem');
const { privateKeyToAccount } = require('viem/accounts');

export const OUT = path.resolve('docs/screenshots/reskin/demo');
mkdirSync(OUT, { recursive: true });

/** Hardhat's well-known accounts (public test keys, never used on any real network). */
export const ACCOUNTS = {
  merchant: getAddress('0x70997970C51812dc3A010C7d01b50e0d17dc79C8'), // #1: the seeded org's receiving wallet
  payerWithDollars: getAddress('0x90F79bf6EB2c4f870365E785982E1f101E93b906'), // #3
  payerWithOnlyQie: getAddress('0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65'), // #4: holds QIE and no QUSDC
};
const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const TOKEN = getAddress('0x5FbDB2315678afecb367f032d93F642f64180aa3');
const chain = {
  id: 31337,
  name: 'Hardhat',
  nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
};
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const deployer = createWalletClient({
  account: privateKeyToAccount(DEPLOYER_KEY),
  chain,
  transport: http(RPC),
});

/** Mints test mQUSDC (the local MockUSDC) to a wallet so it can pay. */
export async function mintTestDollars(to, amount) {
  const abi = [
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
  ];
  const hash = await deployer.writeContract({
    address: TOKEN,
    abi,
    functionName: 'mint',
    args: [to, parseUnits(String(amount), 6)],
  });
  await publicClient.waitForTransactionReceipt({ hash });
}

export const dollarsOf = (who) =>
  publicClient.readContract({
    address: TOKEN,
    abi: [
      {
        type: 'function',
        name: 'balanceOf',
        stateMutability: 'view',
        inputs: [{ type: 'address' }],
        outputs: [{ type: 'uint256' }],
      },
    ],
    functionName: 'balanceOf',
    args: [who],
  });

/** Narration: a title in the log, a pause (so a screen recording can breathe), and a screenshot. */
export function narrator(prefix) {
  const pause = Number(process.env.DEMO_PAUSE ?? 1200);
  let n = 0;
  return {
    async say(title, page, { shot = true } = {}) {
      n += 1;
      console.log(`\n[${n}] ${title}`);
      await sleep(pause);
      if (page && shot)
        await page.screenshot({
          path: path.join(OUT, `${prefix}-${String(n).padStart(2, '0')}.png`),
        });
    },
  };
}

/** The public URL of the newest invoice or link, read from the app's own API in the owner's session. */
export async function newestUrl(page, kind) {
  return page.evaluate(
    async ([k, base]) => {
      const list = await (
        await fetch(k === 'invoice' ? '/api/v1/invoices?limit=1' : '/api/v1/links')
      ).json();
      const first = list.data[0];
      if (k === 'link') return first.url;
      const detail = await (await fetch(`/api/v1/invoices/${first.id}`)).json();
      return detail.publicUrl ?? `${base}/i/${first.publicId}`;
    },
    [kind, BASE],
  );
}
