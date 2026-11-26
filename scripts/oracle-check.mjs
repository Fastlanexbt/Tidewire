// READ-ONLY check of the QIE price feed on mainnet (eth_call and one public HTTP GET; no key, no transaction).
//
//   node scripts/oracle-check.mjs
//
// Prints what the network-fee estimate would do RIGHT NOW: the feed's interface (decimals, description), its latest round,
// how old it is, the QIEDEX price of WQIE, the difference between them, and whether the estimate would be shown or hidden
// under the founder's rules (hidden when older than 1 hour, unreadable, or more than 5% away from QIEDEX).
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.resolve('apps/web/package.json'));
const { createPublicClient, http, parseAbi } = require('viem');

const FEED = '0x3Bc617cF3A4Bb77003e4c556B87b13D556903D17';
const WQIE = '0x0087904d95bee9e5f24dc8852804b547981a9139';
const RPCS = [5, 1, 2, 3, 4].map((n) => `https://rpc${n}mainnet.qie.digital/`);
const MAX_AGE_S = 3600;
const MAX_DEV_BPS = 500;

const client = createPublicClient({
  chain: {
    id: 1990,
    name: 'QIE Mainnet',
    nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 },
    rpcUrls: { default: { http: RPCS } },
  },
  transport: http(RPCS[0]),
});
const abi = parseAbi([
  'function decimals() view returns (uint8)',
  'function description() view returns (string)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);
const call = (functionName) => client.readContract({ address: FEED, abi, functionName });

const [decimals, description, round, gasPrice] = await Promise.all([
  call('decimals'),
  call('description'),
  call('latestRoundData'),
  client.getGasPrice(),
]);
const [roundId, answer, , updatedAt] = round;
const now = Math.floor(Date.now() / 1000);
const age = now - Number(updatedAt);
const price = Number(answer) / 10 ** decimals; // display only
const dex = await fetch('https://api.dex.qie.digital/tokens', { signal: AbortSignal.timeout(8000) })
  .then((r) => r.json())
  .then((b) => b.tokens.find((t) => t.address.toLowerCase() === WQIE)?.priceUsd ?? null)
  .catch(() => null);
const dev = dex ? Math.floor((Math.abs(price - dex) / dex) * 10000) : null;

console.log(`feed ${FEED}`);
console.log(`  description  ${description}`);
console.log(`  decimals     ${decimals}`);
console.log(`  latest round ${roundId}  answer ${answer}  =>  ${price} USD per QIE`);
console.log(
  `  updated      ${new Date(Number(updatedAt) * 1000).toISOString()}  (${Math.floor(age / 60)} min ago)`,
);
console.log(
  `QIEDEX WQIE    ${dex ?? 'unavailable'} USD   difference ${dev === null ? 'n/a' : `${(dev / 100).toFixed(2)} %`}`,
);
console.log(`gas price      ${gasPrice} wei`);
// Source order: (a) the oracle when fresh (and within 5% of QIEDEX when QIEDEX is readable), (b) otherwise QIEDEX
// ("price from QIEDEX"), (c) hidden only when neither is available, or both are fresh and more than 5% apart.
const oracleFresh = age <= MAX_AGE_S && age >= -60;
let source = null;
let note = '';
if (oracleFresh && dex !== null && dev > MAX_DEV_BPS)
  note = `both fresh and ${(dev / 100).toFixed(2)} % apart (> 5 %)`;
else if (oracleFresh) source = 'QIE Oracle';
else if (dex !== null) {
  source = 'QIEDEX';
  note = `the oracle is ${Math.floor(age / 60)} min old (> 60 min), so QIEDEX is used ("price from QIEDEX")`;
} else note = `the oracle is ${Math.floor(age / 60)} min old and QIEDEX is unavailable`;
if (source) {
  const usedPrice = source === 'QIE Oracle' ? price : dex;
  const gas = 150_000n; // one payout with its approval
  const usd = (Number(gas * gasPrice) / 1e18) * usedPrice;
  console.log(
    `\nESTIMATE SHOWN, source ${source}${note ? ` (${note})` : ''}: a payout (about ${gas} gas) costs about ${usd.toFixed(6)} USD in network fees`,
  );
} else {
  console.log(`\nESTIMATE HIDDEN: ${note}`);
}
