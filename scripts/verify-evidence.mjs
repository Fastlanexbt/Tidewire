// READ-ONLY: re-reads every mainnet transaction recorded in docs/MAINNET_LIVE_TEST.md from QIE's public RPC endpoints and
// checks it. It sends nothing, signs nothing and needs no key.
//
//   pnpm verify:evidence
//
// For each transaction: it exists, its status is success, and its block. For each call to the router that emitted a
// PaymentSettled event: the router is the recorded one, the token is QUSDC, and the fee equals floor(amount x 50 / 10000)
// (the published collection fee, which the contract computes the same way).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { createPublicClient, fallback, http, parseAbiItem, decodeEventLog, formatUnits } =
  createRequire(path.join(root, 'packages', 'chain', 'package.json'))('viem');

const ROUTER = '0x30043743De382d54f03eA36236305ca06240F52d';
const QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';
const COLLECTION_BPS = 50n;
const RPCS = [5, 1, 2, 3, 4].map((n) => `https://rpc${n}mainnet.qie.digital/`);
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

const PaymentSettled = parseAbiItem(
  'event PaymentSettled(bytes32 indexed ref, address indexed payer, address indexed merchant, address token, uint256 amount, uint256 fee)',
);

// Every row of the document that links a transaction: "| Step | [`0x…`](…/tx/0x…) |".
const doc = readFileSync(path.join(root, 'docs', 'MAINNET_LIVE_TEST.md'), 'utf8');
const rows = [];
for (const line of doc.split('\n')) {
  const hash = /\/tx\/(0x[0-9a-fA-F]{64})/.exec(line)?.[1];
  if (!hash || rows.some((r) => r.hash === hash)) continue;
  rows.push({ hash, step: line.split('|')[1]?.replace(/\*\*/g, '').trim() ?? '' });
}

const client = createPublicClient({
  chain: {
    id: 1990,
    name: 'QIE Mainnet',
    nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 },
    rpcUrls: { default: { http: RPCS } },
  },
  transport: fallback(RPCS.map((url) => http(url, { timeout: 10_000, retryCount: 1 }))),
});

let failed = 0;
const fail = (msg) => {
  failed += 1;
  console.log(`  FAIL  ${msg}`);
};
console.log(
  `Re-reading ${rows.length} transactions from docs/MAINNET_LIVE_TEST.md on QIE Mainnet (chain ${await client.getChainId()})\n`,
);
for (const row of rows) {
  const [receipt, tx] = await Promise.all([
    client.getTransactionReceipt({ hash: row.hash }),
    client.getTransaction({ hash: row.hash }),
  ]);
  const block = await client.getBlock({ blockNumber: receipt.blockNumber });
  const when = new Date(Number(block.timestamp) * 1000).toISOString().replace('.000Z', 'Z');
  console.log(
    `${receipt.status === 'success' ? 'ok   ' : 'FAIL '} ${row.step.padEnd(40)} block ${receipt.blockNumber}  ${when}  ${short(row.hash)}`,
  );
  if (receipt.status !== 'success') fail(`${row.step}: status is ${receipt.status}`);

  const routerLogs = receipt.logs.filter((l) => same(l.address, ROUTER));
  for (const log of routerLogs) {
    let event;
    try {
      event = decodeEventLog({ abi: [PaymentSettled], data: log.data, topics: log.topics });
    } catch {
      continue; // another router event (for example an admin event)
    }
    const { payer, merchant, token, amount, fee } = event.args;
    const expectedFee = (amount * COLLECTION_BPS) / 10_000n;
    console.log(
      `       PaymentSettled: payer ${short(payer)} -> merchant ${short(merchant)}, amount ${formatUnits(amount, 6)} QUSDC, fee ${formatUnits(fee, 6)} (expected floor(${amount} x 50 / 10000) = ${expectedFee})`,
    );
    if (!same(token, QUSDC)) fail(`${row.step}: the token is not QUSDC`);
    if (fee !== expectedFee) fail(`${row.step}: the fee is not floor(amount x 50 / 10000)`);
  }
  if (!routerLogs.length && !same(tx.to ?? '', ROUTER)) {
    // approve, swap and deployment transactions: only the status is checked
  }
}
console.log(
  failed
    ? `\n${failed} check(s) FAILED`
    : `\nAll ${rows.length} transactions exist on chain with status success; every PaymentSettled event is from the router, in QUSDC, with the fee the formula gives.`,
);
process.exit(failed ? 1 : 0);
