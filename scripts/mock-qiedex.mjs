// A LOCAL stand-in for QIEDEX, for development and the Pay with QIE acceptance run. There is no QIEDEX on the local chain,
// so this deploys a mock QIE/mQUSDC pair (MockQiedexRouter, a Uniswap V2-style constant-product pool) to the running
// Hardhat node and serves the same API shapes the real https://api.dex.qie.digital does for /health, /tokens,
// /tokens/verified, /quote and /swap: exact-OUTPUT swaps of native QIE (Pay with QIE) and exact-INPUT swaps in BOTH directions, QIE to the token\n// and the token to QIE with its exact-amount approval (the swap page). NEVER for mainnet.
//
//   pnpm chain:node ; pnpm contracts:deploy:local                 (first)
//   node scripts/mock-qiedex.mjs                                  (prints the two values below)
//   QIEDEX_API_URL=http://127.0.0.1:4010 QIEDEX_ROUTER=<printed> pnpm dev
//
// Options (environment): PORT (4010), RPC (http://127.0.0.1:8545), POOL_QIE (5000), POOL_TOKEN (800: so 0.16 per QIE and a
// 3% impact limit of about 23 mQUSDC, small on purpose so the limit is easy to see), CHAIN_ID (31337).
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.resolve('apps/web/package.json'));
const {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  getAddress,
  http: httpTransport,
  parseAbi,
  parseEther,
} = require('viem');
const { privateKeyToAccount } = require('viem/accounts');

const PORT = Number(process.env.PORT ?? 4010);
const RPC = process.env.RPC ?? 'http://127.0.0.1:8545';
const CHAIN_ID = Number(process.env.CHAIN_ID ?? 31337);
const POOL_QIE = process.env.POOL_QIE ?? '5000';
const POOL_TOKEN = BigInt(process.env.POOL_TOKEN ?? '800') * 1_000_000n;
const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const TOKEN = getAddress('0x5FbDB2315678afecb367f032d93F642f64180aa3'); // mQUSDC from `pnpm contracts:deploy:local`
const NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const WQIE = '0x0087904D95BEe9E5F24dc8852804b547981A9139'; // the path's first hop: the mock ignores it, the shape matches
const chain = {
  id: CHAIN_ID,
  name: 'local',
  nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
};
const publicClient = createPublicClient({ chain, transport: httpTransport(RPC) });
const deployer = createWalletClient({
  account: privateKeyToAccount(DEPLOYER_KEY),
  chain,
  transport: httpTransport(RPC),
});

const artifact = JSON.parse(
  readFileSync(
    path.resolve(
      'packages/contracts/artifacts/contracts/test/MockQiedexRouter.sol/MockQiedexRouter.json',
    ),
    'utf8',
  ),
);
const routerAbi = parseAbi([
  'function reserveQie() view returns (uint256)',
  'function reserveToken() view returns (uint256)',
  'function addLiquidity(uint256 tokenAmount) payable',
  'function swapETHForExactTokens(uint256 amountOut, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
]);
const erc20 = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
]);
const wait = (hash) => publicClient.waitForTransactionReceipt({ hash });

// ── deploy the pool ─────────────────────────────────────────────────────────────────────────────────
const deployed = await wait(
  await deployer.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [TOKEN] }),
);
const ROUTER = getAddress(deployed.contractAddress);
await wait(
  await deployer.writeContract({
    address: TOKEN,
    abi: erc20,
    functionName: 'mint',
    args: [deployer.account.address, POOL_TOKEN],
  }),
);
await wait(
  await deployer.writeContract({
    address: TOKEN,
    abi: erc20,
    functionName: 'approve',
    args: [ROUTER, POOL_TOKEN],
  }),
);
await wait(
  await deployer.writeContract({
    address: ROUTER,
    abi: routerAbi,
    functionName: 'addLiquidity',
    args: [POOL_TOKEN],
    value: parseEther(POOL_QIE),
  }),
);

// ── the API ─────────────────────────────────────────────────────────────────────────────────────────
const reserves = async () => ({
  qie: await publicClient.readContract({
    address: ROUTER,
    abi: routerAbi,
    functionName: 'reserveQie',
  }),
  token: await publicClient.readContract({
    address: ROUTER,
    abi: routerAbi,
    functionName: 'reserveToken',
  }),
});
const tokenIn = {
  address: NATIVE,
  symbol: 'QIE',
  name: 'QIE',
  decimals: 18,
  status: 'verified',
  statusSource: 'native',
  isNative: true,
  priceUsd: 0.16,
};
const tokenOut = {
  address: TOKEN.toLowerCase(),
  symbol: 'mQUSDC',
  name: 'Mock QUSDC',
  decimals: 6,
  status: 'verified',
  statusSource: 'official-list',
  priceUsd: 1,
  flags: [],
};
const dec = (v, d) => {
  const s = v.toString().padStart(d + 1, '0');
  return `${s.slice(0, -d)}.${s.slice(-d)}`.replace(/\.?0+$/, '');
};

const isNativeName = (v) => v?.toUpperCase() === 'QIE' || v?.toLowerCase() === NATIVE;

// Builds a quote for the three shapes the app asks for: QIE -> token exact output (Pay with QIE), QIE -> token exact input and
// token -> QIE exact input (the swap page). The unsigned transactions are built in the /swap handler below from `_kind`.
async function build(q) {
  const inNative = isNativeName(q.get('tokenIn'));
  const outNative = isNativeName(q.get('tokenOut'));
  if (inNative === outNative) throw new HttpError(400, 'the mock quotes QIE against its one token');
  const other = (inNative ? q.get('tokenOut') : q.get('tokenIn'))?.toLowerCase();
  if (other !== TOKEN.toLowerCase()) throw new HttpError(404, 'unknown token');
  const exactIn = Boolean(q.get('amountIn'));
  if (exactIn === Boolean(q.get('amountOut')))
    throw new HttpError(400, 'give exactly one of amountIn and amountOut');
  if (!exactIn && !inNative)
    throw new HttpError(400, 'the mock supports exact output only for QIE in');
  const slippage = BigInt(q.get('slippageBps') ?? '50');
  const r = await reserves();
  const reserveIn = inNative ? r.qie : r.token;
  const reserveOut = inNative ? r.token : r.qie;
  let amountIn;
  let amountOut;
  if (exactIn) {
    amountIn = BigInt(q.get('amountIn'));
    if (amountIn <= 0n) throw new HttpError(422, 'insufficient input');
    amountOut = (amountIn * 997n * reserveOut) / (reserveIn * 1000n + amountIn * 997n); // Uniswap V2 getAmountOut
  } else {
    amountOut = BigInt(q.get('amountOut'));
    if (amountOut <= 0n || amountOut >= reserveOut)
      throw new HttpError(422, 'insufficient liquidity');
    amountIn = (reserveIn * amountOut * 1000n) / ((reserveOut - amountOut) * 997n) + 1n; // Uniswap V2 getAmountIn
  }
  const minOut = exactIn ? (amountOut * (10_000n - slippage)) / 10_000n : amountOut;
  const maxIn = exactIn ? amountIn : (amountIn * (10_000n + slippage)) / 10_000n;
  const impactPct = (Number(amountIn) / (Number(reserveIn) + Number(amountIn))) * 100; // excludes the 0.3% pool fee, like QIEDEX
  const priceQiePerToken = Number(r.qie) / 1e18 / (Number(r.token) / 1e6);
  const usdIn = inNative ? (Number(amountIn) / 1e18) * 0.16 : Number(amountIn) / 1e6;
  const usdOut = inNative ? Number(amountOut) / 1e6 : (Number(amountOut) / 1e18) * 0.16;
  const max3 = (0.03 * Number(r.token)) / 1.03 / 1e6; // the largest QUSDC value that keeps impact at or below 3%
  const warnings =
    impactPct > 3
      ? [
          {
            code: 'PRICE_IMPACT_HIGH',
            severity: 'warning',
            message: `Price impact is ${impactPct.toFixed(2)}% (over 3%). Consider a smaller amount.`,
          },
        ]
      : [];
  // Like the real QIEDEX when it is told who the sender is (`from`): an info note about gas and, if the sender holds less of the
  // INPUT asset than the swap can use, a DANGER warning INSUFFICIENT_BALANCE with requiresConfirmation (captured live, 26 Nov
  // 2026). Without this the mock hid a real-world case from the acceptance run.
  let balance = null;
  let requiresConfirmation = false;
  let allowance = null;
  const sender = q.get('from');
  if (sender) {
    const who = getAddress(sender);
    const held = inNative
      ? await publicClient.getBalance({ address: who })
      : await publicClient.readContract({
          address: TOKEN,
          abi: erc20,
          functionName: 'balanceOf',
          args: [who],
        });
    if (inNative)
      warnings.push({
        code: 'KEEP_GAS_RESERVE',
        severity: 'info',
        message:
          'Leave native QIE for gas in addition to the swap value. balance.sufficient only checks the swap amount, not gas.',
      });
    balance = {
      token: inNative ? NATIVE : TOKEN.toLowerCase(),
      balance: held.toString(),
      sufficient: held >= maxIn,
    };
    if (held < maxIn) {
      warnings.push({
        code: 'INSUFFICIENT_BALANCE',
        severity: 'danger',
        message: `Sender balance ${held} is below the required ${maxIn} (raw units).`,
      });
      requiresConfirmation = true;
    }
    if (!inNative)
      allowance = await publicClient.readContract({
        address: TOKEN,
        abi: erc20,
        functionName: 'allowance',
        args: [who, ROUTER],
      });
  }
  const method = exactIn
    ? inNative
      ? 'swapExactETHForTokens'
      : 'swapExactTokensForETH'
    : 'swapETHForExactTokens';
  return {
    chainId: CHAIN_ID,
    kind: 'swap',
    tradeType: exactIn ? 'exactIn' : 'exactOut',
    source: 'mock-qiedex',
    // The two assets: native QIE (	okenIn above) and the mock token (	okenOut above), in the direction asked.
    tokenIn: inNative ? tokenIn : tokenOut,
    tokenOut: inNative ? tokenOut : tokenIn,
    amountIn: amountIn.toString(),
    amountInDecimal: dec(amountIn, inNative ? 18 : 6),
    amountOut: amountOut.toString(),
    amountOutDecimal: dec(amountOut, inNative ? 6 : 18),
    minAmountOut: minOut.toString(),
    minAmountOutDecimal: dec(minOut, inNative ? 6 : 18),
    maxAmountIn: maxIn.toString(),
    maxAmountInDecimal: dec(maxIn, inNative ? 18 : 6),
    slippageBps: Number(slippage),
    path: inNative
      ? [WQIE.toLowerCase(), TOKEN.toLowerCase()]
      : [TOKEN.toLowerCase(), WQIE.toLowerCase()],
    pathSymbols: inNative ? ['QIE', 'mQUSDC'] : ['mQUSDC', 'QIE'],
    pools: [],
    priceImpactPct: Math.round(impactPct * 10000) / 10000,
    totalCostPct: Math.round((impactPct + 0.3) * 10000) / 10000,
    fee: {
      bps: 30,
      percentPerHop: 0.3,
      hops: 1,
      totalPercent: 0.3,
      note: 'Paid to liquidity providers, included in amountOut.',
    },
    executionPrice: usdOut > 0 ? usdIn / usdOut : null,
    midPrice: priceQiePerToken,
    sizeGuidance: { maxUsdFor3PctImpact: max3 },
    warnings,
    requiresConfirmation,
    balance,
    spender: inNative ? null : ROUTER.toLowerCase(),
    router: ROUTER.toLowerCase(),
    method,
    routerCheck: { matches: true },
    alternatives: [],
    quotedAt: Math.floor(Date.now() / 1000),
    _kind: exactIn ? (inNative ? 'exactInQie' : 'exactInToken') : 'exactOutQie',
    _in: amountIn,
    _out: amountOut,
    _minOut: minOut,
    _maxIn: maxIn,
    _allowance: allowance,
  };
}
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(body));
};

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
      if (url.pathname === '/health')
        return send(res, 200, {
          ok: true,
          mock: true,
          router: ROUTER,
          token: TOKEN,
          chainId: CHAIN_ID,
        });
      if (url.pathname === '/tokens/verified') {
        return send(res, 200, {
          name: 'Mock QIEDEX verified list',
          timestamp: new Date().toISOString(),
          tokens: [
            {
              chainId: CHAIN_ID,
              address: TOKEN.toLowerCase(),
              symbol: 'mQUSDC',
              name: 'Mock QUSDC',
              decimals: 6,
              tags: ['verified'],
            },
          ],
        });
      }
      if (url.pathname === '/tokens')
        return send(res, 200, {
          count: 1,
          tokens: [{ address: WQIE.toLowerCase(), symbol: 'WQIE', priceUsd: 0.16 }],
        });
      if (url.pathname === '/quote' || url.pathname === '/swap') {
        const { _kind, _in, _out, _minOut, _maxIn, _allowance, ...quote } = await build(
          url.searchParams,
        );
        if (url.pathname === '/quote') return send(res, 200, quote);
        const recipient = getAddress(
          url.searchParams.get('recipient') ??
            (() => {
              throw new HttpError(400, 'recipient is required');
            })(),
        );
        const asked = Number(url.searchParams.get('deadline') ?? 1200);
        const deadline = asked < 1e9 ? Math.floor(Date.now() / 1000) + asked : asked;
        const from = url.searchParams.get('from')?.toLowerCase() ?? null;
        let data;
        let value = '0x0';
        let approval = null;
        if (_kind === 'exactOutQie') {
          data = encodeFunctionData({
            abi: routerAbi,
            functionName: 'swapETHForExactTokens',
            args: [_out, [WQIE, TOKEN], recipient, BigInt(deadline)],
          });
          value = `0x${_maxIn.toString(16)}`;
        } else if (_kind === 'exactInQie') {
          data = encodeFunctionData({
            abi: routerAbi,
            functionName: 'swapExactETHForTokens',
            args: [_minOut, [WQIE, TOKEN], recipient, BigInt(deadline)],
          });
          value = `0x${_in.toString(16)}`;
        } else {
          data = encodeFunctionData({
            abi: routerAbi,
            functionName: 'swapExactTokensForETH',
            args: [_in, _minOut, [TOKEN, WQIE], recipient, BigInt(deadline)],
          });
          const approveData = encodeFunctionData({
            abi: erc20,
            functionName: 'approve',
            args: [ROUTER, _in],
          });
          approval = {
            needed: _allowance === null ? null : _allowance < _in,
            spender: ROUTER.toLowerCase(),
            amount: _in.toString(),
            tx: {
              to: TOKEN.toLowerCase(),
              data: approveData,
              value: '0x0',
              chainId: CHAIN_ID,
              from,
            },
          };
          if (approval.needed === false) approval.tx = null;
        }
        return send(res, 200, {
          ...quote,
          recipient: recipient.toLowerCase(),
          deadline,
          tx: { to: ROUTER.toLowerCase(), data, value, chainId: CHAIN_ID, from },
          approval,
        });
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      send(res, e.status ?? 500, { error: e.message });
    }
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(
      `mock QIEDEX listening on http://127.0.0.1:${PORT} (pool: ${POOL_QIE} QIE / ${POOL_TOKEN / 1_000_000n} mQUSDC)`,
    );
    console.log(`QIEDEX_API_URL=http://127.0.0.1:${PORT}`);
    console.log(`QIEDEX_ROUTER=${ROUTER}`);
  });
