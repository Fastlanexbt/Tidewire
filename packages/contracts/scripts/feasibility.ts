/**
 * Tidewire × QIE feasibility test.
 *
 * Answers one question with evidence: "Can QIE Blockchain carry everything Tidewire needs?"
 * Tidewire uses QIE MAINNET ONLY (chain 1990). Local development uses the in-process Hardhat chain (31337).
 *
 *   READ-ONLY checks (safe on any network, no funds needed):
 *     R1 chain id matches the configured network
 *     R2 every RPC endpoint responds; latency + head block per endpoint
 *     R3 block time (last 50 blocks), block gas limit, EIP-1559 base fee present
 *     R4 opcode support: PUSH0 (Shanghai), TLOAD (Cancun) via eth_estimateGas on tiny init code
 *     R5 eth_getLogs maximum workable block range (1k / 5k / 10k / 50k)
 *     R6 (mainnet only) QUSDC + WUSDC: code exists, symbol, decimals, supply, backing ratio
 *
 *   WRITE checks (only with FEASIBILITY_WRITE=1):
 *     Local Hardhat (31337): deploys MockUSDC + TidewireRouter and uses large mock amounts.
 *     QIE Mainnet (1990): also needs FEASIBILITY_ALLOW_MAINNET=1 and FEASIBILITY_RECIPIENT (your own
 *       second wallet). NEVER deploys MockUSDC: uses real QUSDC, tiny amounts (≤ 1.00 QUSDC hard cap),
 *       exact approvals, and a 10-second countdown before the first transaction.
 *     W1 deploy TidewireRouter (+ MockUSDC on local only), allowlist the token
 *     W2 pay()      — gas, time to receipt, time to CONFIRMATIONS
 *     W3 payout()   — gas
 *     W4 batchPayout() with 10 / 50 / 200 lines — gas, fits block gas limit
 *     W5 events are retrievable with getLogs and decode correctly; router balance stays 0
 *     W6 replay of identical pay() reverts (AlreadySettled)
 *
 * Output: prints a table and writes feasibility-report-<chainId>.md + .json
 *
 * Usage:
 *   npx hardhat run scripts/feasibility.ts                            # in-process hardhat (self-test)
 *   npx hardhat run scripts/feasibility.ts --network qieMainnet       # read-only mainnet
 *   (mainnet write test: see docs/QIE_FEASIBILITY.md §4; needs DEPLOYER_PRIVATE_KEY in YOUR shell)
 */
import hre from "hardhat";
import { writeFileSync } from "node:fs";
import {
  createPublicClient,
  defineChain,
  formatEther,
  formatUnits,
  http,
  isAddress,
  keccak256,
  toHex,
  parseAbiItem,
  getAddress,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from "viem";

type Status = "PASS" | "WARN" | "FAIL" | "SKIP";
interface Result {
  id: string;
  check: string;
  status: Status;
  detail: string;
}
const results: Result[] = [];
const record = (id: string, check: string, status: Status, detail: string) => {
  results.push({ id, check, status, detail });
  console.log(`[${status}] ${id} ${check}: ${detail}`);
};

const RPCS: Record<number, string[]> = {
  1990: [1, 2, 3, 4, 5].map((i) => `https://rpc${i}mainnet.qie.digital/`),
};
const EXPLORER = "https://mainnet.qie.digital";

// Explicit chain definition so hardhat-viem never has to look QIE up in viem's built-in chain list.
const QIE_MAINNET: Chain = defineChain({
  id: 1990,
  name: "QIE Mainnet",
  nativeCurrency: { name: "QIE", symbol: "QIE", decimals: 18 },
  rpcUrls: { default: { http: RPCS[1990]! } },
  blockExplorers: { default: { name: "QIE Explorer", url: EXPLORER } },
});

// Mainnet token facts as read from the QIE Blockscout explorer on 24 Nov 2026 — re-verified live below.
const MAINNET_TOKENS = {
  QUSDC: getAddress("0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5"),
  WUSDC: getAddress("0xA6d5BadE588699aD37dc29110aca0852575e26cb"),
};

const erc20Abi = [
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

const CONFIRMATIONS = Number(process.env.CONFIRMATIONS ?? 3);
const randRef = (): Hex => keccak256(toHex(`${Date.now()}-${Math.random()}`));
const ms = (t0: number) => `${Date.now() - t0} ms`;
const sleep = (t: number) => new Promise((r) => setTimeout(r, t));

// Set when the mainnet write test deploys its router; printed in the report header.
let feasibilityRouter: Address | undefined;

async function readOnlyChecks(pc: PublicClient, chainId: number) {
  // R1
  const actual = await pc.getChainId();
  record("R1", "Chain ID", actual === chainId ? "PASS" : "FAIL", `expected ${chainId}, got ${actual}`);

  // R2
  const rpcs = RPCS[chainId] ?? [];
  if (rpcs.length === 0) {
    record("R2", "RPC endpoints", "SKIP", "local network");
  } else {
    let ok = 0;
    for (const url of rpcs) {
      const t0 = Date.now();
      try {
        const c = createPublicClient({ transport: http(url, { timeout: 10_000, retryCount: 0 }) });
        const head = await c.getBlockNumber();
        ok++;
        record("R2", `RPC ${url}`, "PASS", `head ${head}, ${ms(t0)}`);
      } catch (e) {
        record("R2", `RPC ${url}`, "WARN", `unreachable (${(e as Error).message.slice(0, 80)})`);
      }
    }
    record("R2", "RPC redundancy", ok >= 2 ? "PASS" : ok === 1 ? "WARN" : "FAIL", `${ok}/${rpcs.length} endpoints healthy`);
  }

  // R3
  const head = await pc.getBlock();
  const span = head.number >= 50n ? 50n : head.number;
  if (span > 0n) {
    const old = await pc.getBlock({ blockNumber: head.number - span });
    const avg = Number(head.timestamp - old.timestamp) / Number(span);
    record("R3", "Average block time", avg <= 10 ? "PASS" : "WARN", `${avg.toFixed(2)} s over last ${span} blocks`);
  } else {
    record("R3", "Average block time", "SKIP", "chain too short");
  }
  record("R3", "Block gas limit", head.gasLimit >= 30_000_000n ? "PASS" : "WARN", head.gasLimit.toString());
  record(
    "R3",
    "EIP-1559 base fee",
    head.baseFeePerGas != null ? "PASS" : "WARN",
    head.baseFeePerGas != null ? `${head.baseFeePerGas} wei` : "absent (legacy gas pricing)",
  );
  const gasPrice = await pc.getGasPrice();
  record("R3", "Gas price", "PASS", `${gasPrice} wei`);

  // R4 — opcode support via estimateGas on contract-creation init code
  const probes: { name: string; code: Hex }[] = [
    { name: "PUSH0 (Shanghai)", code: "0x5f5ff3" }, // PUSH0 PUSH0 RETURN
    { name: "TLOAD (Cancun)", code: "0x60005c5060006000f3" }, // PUSH1 0 TLOAD POP PUSH1 0 PUSH1 0 RETURN
  ];
  for (const p of probes) {
    try {
      await pc.estimateGas({ data: p.code, account: "0x000000000000000000000000000000000000dEaD" });
      record("R4", `Opcode ${p.name}`, "PASS", "supported (informational; Tidewire compiles for paris and does not need it)");
    } catch {
      record("R4", `Opcode ${p.name}`, "WARN", "NOT supported — keep evmVersion 'paris' (already the case)");
    }
  }

  // R5 — getLogs range
  let maxOk = 0n;
  for (const range of [1_000n, 5_000n, 10_000n, 50_000n]) {
    if (head.number < range) break;
    try {
      await pc.getLogs({ fromBlock: head.number - range, toBlock: head.number });
      maxOk = range;
    } catch {
      break;
    }
  }
  record(
    "R5",
    "eth_getLogs max range",
    maxOk >= 1_000n ? "PASS" : head.number < 1_000n ? "SKIP" : "WARN",
    maxOk > 0n ? `${maxOk} blocks OK (set INDEXER_MAX_RANGE <= this)` : "could not test",
  );

  // R6 — mainnet tokens
  if (chainId !== 1990) {
    record("R6", "QUSDC/WUSDC on mainnet", "SKIP", "not mainnet");
    return;
  }
  const info: Record<string, { supply: bigint; decimals: number }> = {};
  for (const [label, address] of Object.entries(MAINNET_TOKENS) as [string, Address][]) {
    const code = await pc.getCode({ address });
    if (!code || code === "0x") {
      record("R6", `${label} code`, "FAIL", `${address} has no code`);
      continue;
    }
    const [symbol, decimals, supply] = await Promise.all([
      pc.readContract({ address, abi: erc20Abi, functionName: "symbol" }),
      pc.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
      pc.readContract({ address, abi: erc20Abi, functionName: "totalSupply" }),
    ]);
    info[label] = { supply, decimals };
    const okSym = label === "QUSDC" ? symbol === "QUSDC" && decimals === 6 : decimals === 6;
    record("R6", `${label} ${address}`, okSym ? "PASS" : "FAIL", `symbol=${symbol} decimals=${decimals} supply=${supply}`);
  }
  if (info.QUSDC && info.WUSDC) {
    const ratio = Number((info.WUSDC.supply * 10_000n) / (info.QUSDC.supply || 1n)) / 100;
    record("R6", "WUSDC/QUSDC backing ratio", ratio >= 99 ? "PASS" : "WARN", `${ratio}% (WUSDC supply vs QUSDC supply)`);
    const usd = Number(info.QUSDC.supply / 1_000_000n);
    record(
      "R6",
      "QUSDC liquidity",
      usd >= 100_000 ? "PASS" : "WARN",
      `~$${usd.toLocaleString()} QUSDC in existence — payers must bridge USDC → WUSDC → QUSDC`,
    );
  }
}

type WalletClient = Awaited<ReturnType<typeof hre.viem.getWalletClients>>[number];
type WaitConf = (hash: Hex) => Promise<{ r: TransactionReceipt; tReceipt: number; tConf: number }>;

async function writeChecks(pc: PublicClient, chainId: number, chain: Chain | undefined) {
  if (process.env.FEASIBILITY_WRITE !== "1") {
    record("W*", "Write tests", "SKIP", "set FEASIBILITY_WRITE=1 to run");
    return;
  }
  if (chainId === 1990 && process.env.FEASIBILITY_ALLOW_MAINNET !== "1") {
    record("W*", "Write tests", "SKIP", "refused on mainnet (set FEASIBILITY_ALLOW_MAINNET=1 to spend real gas)");
    return;
  }
  if (chainId !== 1990 && chainId !== 31337) {
    record("W*", "Write tests", "SKIP", `chain ${chainId} is not used by Tidewire (local 31337 or QIE Mainnet 1990 only)`);
    return;
  }
  const wallets = await hre.viem.getWalletClients(chain ? { chain } : undefined);
  const owner = wallets[0];
  if (!owner) throw new Error("No signer. Set DEPLOYER_PRIVATE_KEY in your shell.");
  const me = owner.account.address;

  const waitConf: WaitConf = async (hash: Hex) => {
    const t0 = Date.now();
    const r = await pc.waitForTransactionReceipt({ hash });
    const tReceipt = Date.now() - t0;
    if (CONFIRMATIONS > 1) {
      // Local Hardhat only mines on new txs; mine the extra blocks so confirmations can accrue.
      if (chainId === 31337) await hre.network.provider.send("hardhat_mine", [toHex(CONFIRMATIONS)]);
      await pc.waitForTransactionReceipt({ hash, confirmations: CONFIRMATIONS });
    }
    return { r, tReceipt, tConf: Date.now() - t0 };
  };

  if (chainId === 1990) {
    await mainnetWriteChecks(pc, owner, waitConf);
    return;
  }

  // ---- Local Hardhat (31337) only below this line ----

  // W1
  const usdc = await hre.viem.deployContract("MockUSDC", []);
  const router = await hre.viem.deployContract("TidewireRouter", [me, me, 50, 0]);
  await waitConf(await router.write.setTokenAllowed([usdc.address, true]));
  record("W1", "Deploy MockUSDC + TidewireRouter", "PASS", `router ${router.address}`);

  const bigAmount = 10_000_000n * 1_000_000n;
  await waitConf(await usdc.write.mint([me, bigAmount]));
  await waitConf(await usdc.write.approve([router.address, bigAmount]));

  // Recipients: deterministic fresh addresses
  const recips = Array.from({ length: 200 }, (_, i) => getAddress(`0x${(i + 1).toString(16).padStart(40, "0")}`));
  const merchant = recips[0]!;

  // W2
  const payAmount = 1_250_500_000n; // 1,250.50
  const ref = randRef();
  const { r: payR, tReceipt, tConf } = await waitConf(await router.write.pay([ref, usdc.address, merchant, payAmount]));
  record("W2", "pay()", payR.status === "success" ? "PASS" : "FAIL", `gas ${payR.gasUsed}, receipt ${tReceipt} ms, ${CONFIRMATIONS} conf ${tConf} ms`);

  // W3
  const { r: poR } = await waitConf(await router.write.payout([randRef(), usdc.address, recips[1]!, 450_000_000n]));
  record("W3", "payout()", poR.status === "success" ? "PASS" : "FAIL", `gas ${poR.gasUsed}`);

  // W4
  const block = await pc.getBlock();
  for (const n of [10, 50, 200]) {
    const refs = Array.from({ length: n }, () => randRef());
    const amts = Array.from({ length: n }, (_, i) => BigInt(i + 1) * 1_000_000n);
    try {
      const { r } = await waitConf(
        await router.write.batchPayout([randRef(), usdc.address, refs, recips.slice(0, n), amts]),
      );
      const share = Number((r.gasUsed * 10_000n) / block.gasLimit) / 100;
      record("W4", `batchPayout(${n})`, r.status === "success" ? "PASS" : "FAIL", `gas ${r.gasUsed} (${share}% of block gas limit)`);
    } catch (e) {
      record("W4", `batchPayout(${n})`, "FAIL", (e as Error).message.slice(0, 120));
    }
  }

  // W5
  const evt = parseAbiItem(
    "event PaymentSettled(bytes32 indexed ref, address indexed payer, address indexed merchant, address token, uint256 amount, uint256 fee)",
  );
  const logs = await pc.getLogs({ address: router.address, event: evt, fromBlock: payR.blockNumber, toBlock: payR.blockNumber });
  const l = logs[0];
  const okLog = !!l && l.args.ref === ref && l.args.amount === payAmount && l.args.fee === (payAmount * 50n) / 10_000n;
  record("W5", "Event indexing (getLogs + decode)", okLog ? "PASS" : "FAIL", okLog ? `fee ${l!.args.fee} matches floor(amount*50/10000)` : "event missing or mismatched");
  const routerBal = await usdc.read.balanceOf([router.address]);
  record("W5", "Router holds no funds", routerBal === 0n ? "PASS" : "FAIL", `balance ${routerBal}`);

  // W6
  try {
    await pc.simulateContract({
      account: owner.account,
      address: router.address,
      abi: router.abi,
      functionName: "pay",
      args: [ref, usdc.address, merchant, payAmount],
    });
    record("W6", "Replay protection", "FAIL", "identical pay() did not revert");
  } catch (e) {
    const msg = (e as Error).message;
    record("W6", "Replay protection", msg.includes("AlreadySettled") ? "PASS" : "WARN", msg.includes("AlreadySettled") ? "reverted AlreadySettled" : msg.slice(0, 120));
  }
}

// ---------------------------------------------------------------------------
// Mainnet write test: real QUSDC, tiny amounts, hard spending cap. Never deploys MockUSDC.
// ---------------------------------------------------------------------------
const MAINNET_PAY = 100_000n; // 0.10 QUSDC
const MAINNET_PAYOUT = 100_000n; // 0.10 QUSDC
const MAINNET_BATCH_LINE = 1n; // 0.000001 QUSDC per line
const MAINNET_BATCH_SIZES = [10, 50, 200];
const MAINNET_SPEND_CAP = 1_000_000n; // 1.00 QUSDC: abort if the plan exceeds this
const MIN_QIE_BALANCE = 50_000_000_000_000_000n; // 0.05 QIE (founder budget decision, 26 Nov 2026; this test is skipped anyway)
const MIN_QUSDC_BALANCE = 1_000_000n; // 1.00 QUSDC
const COLLECTION_FEE_BPS = 50;
const PAYOUT_FEE_BPS = 0;
const COUNTDOWN_S = 10;

async function mainnetWriteChecks(pc: PublicClient, owner: WalletClient, waitConf: WaitConf) {
  const me = owner.account.address;
  const QUSDC = MAINNET_TOKENS.QUSDC;
  const clients = { client: { public: pc, wallet: owner } } as const;

  // --- Recipient guard ---
  const rawRecipient = process.env.FEASIBILITY_RECIPIENT?.trim();
  if (!rawRecipient || !isAddress(rawRecipient)) {
    record("W*", "Mainnet write test", "FAIL", "refused: FEASIBILITY_RECIPIENT is missing or not a valid address (set it to your own second wallet)");
    return;
  }
  const recipient = getAddress(rawRecipient);
  if (recipient === getAddress(me)) {
    record("W*", "Mainnet write test", "FAIL", "refused: FEASIBILITY_RECIPIENT must be a different wallet from the deployer");
    return;
  }

  // --- Spend plan + hard cap ---
  const batchTotal = MAINNET_BATCH_SIZES.reduce((s, n) => s + BigInt(n) * MAINNET_BATCH_LINE, 0n);
  // Collection fee is taken out of the pay amount; payout fee is 0. Approve exactly what will be pulled.
  const payoutFeeTotal = ((MAINNET_PAYOUT + batchTotal) * BigInt(PAYOUT_FEE_BPS)) / 10_000n;
  const plannedTotal = MAINNET_PAY + MAINNET_PAYOUT + batchTotal + payoutFeeTotal;
  const fmt = (u: bigint) => `${formatUnits(u, 6)} QUSDC`;

  const [qieBal, qusdcBal, gasPrice] = await Promise.all([
    pc.getBalance({ address: me }),
    pc.readContract({
      address: QUSDC,
      abi: [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as const,
      functionName: "balanceOf",
      args: [me],
    }),
    pc.getGasPrice(),
  ]);
  // Rough upper bound: deploy (~1.5M) + allowlist + approve + pay + payout + batches (~13M) ≈ 16M gas.
  const estGasCost = 16_000_000n * gasPrice;

  console.log(`
==================== MAINNET WRITE TEST: PLANNED SPEND ====================
Deployer (you):            ${me}
Recipient (your 2nd wallet): ${recipient}
Token:                     QUSDC ${QUSDC}
pay():                     ${fmt(MAINNET_PAY)}  (fee ${COLLECTION_FEE_BPS} bps goes back to the deployer)
payout():                  ${fmt(MAINNET_PAYOUT)}
batchPayout(${MAINNET_BATCH_SIZES.join("/")}):   ${MAINNET_BATCH_SIZES.reduce((a, b) => a + b, 0)} lines × ${fmt(MAINNET_BATCH_LINE)} = ${fmt(batchTotal)}
TOTAL QUSDC leaving deployer: ${fmt(plannedTotal)}   (hard cap ${fmt(MAINNET_SPEND_CAP)})
Exact approval to router:  ${fmt(plannedTotal)}   (never unlimited)
Est. network fees:         ~${formatEther(estGasCost)} QIE (upper bound at ${gasPrice} wei/gas)
Deployer balances:         ${formatEther(qieBal)} QIE, ${fmt(qusdcBal)}
============================================================================`);

  if (plannedTotal > MAINNET_SPEND_CAP) {
    record("W*", "Mainnet spend cap", "FAIL", `aborted: planned ${fmt(plannedTotal)} exceeds cap ${fmt(MAINNET_SPEND_CAP)}`);
    return;
  }
  if (qieBal < MIN_QIE_BALANCE) {
    record("W*", "Mainnet QIE balance", "FAIL", `aborted: deployer has ${formatEther(qieBal)} QIE, needs ≥ 0.05 QIE`);
    return;
  }
  if (qusdcBal < MIN_QUSDC_BALANCE) {
    record("W*", "Mainnet QUSDC balance", "FAIL", `aborted: deployer has ${fmt(qusdcBal)}, needs ≥ 1.00 QUSDC`);
    return;
  }
  record("W*", "Mainnet spend plan", "PASS", `${fmt(plannedTotal)} to ${recipient} (cap ${fmt(MAINNET_SPEND_CAP)})`);

  for (let s = COUNTDOWN_S; s > 0; s--) {
    process.stdout.write(`\rStarting in ${s}s. Press Ctrl+C to cancel...  `);
    await sleep(1000);
  }
  process.stdout.write("\n");

  // W1 — fresh router, real QUSDC allowlisted. No MockUSDC on mainnet.
  const router = await hre.viem.deployContract("TidewireRouter", [me, me, COLLECTION_FEE_BPS, PAYOUT_FEE_BPS], clients);
  feasibilityRouter = router.address;
  await waitConf(await router.write.setTokenAllowed([QUSDC, true]));
  record(
    "W1",
    "Deploy TidewireRouter (feasibility test router, not production) + allowlist QUSDC",
    "PASS",
    `router ${router.address} ${EXPLORER}/address/${router.address}`,
  );

  // Exact approval only.
  const qusdc = await hre.viem.getContractAt("@openzeppelin/contracts/token/ERC20/IERC20.sol:IERC20", QUSDC, clients);
  await waitConf(await qusdc.write.approve([router.address, plannedTotal]));

  // W2
  const ref = randRef();
  const { r: payR, tReceipt, tConf } = await waitConf(await router.write.pay([ref, QUSDC, recipient, MAINNET_PAY]));
  record(
    "W2",
    "pay()",
    payR.status === "success" ? "PASS" : "FAIL",
    `gas ${payR.gasUsed}, receipt ${tReceipt} ms, ${CONFIRMATIONS} conf ${tConf} ms, tx ${payR.transactionHash}`,
  );

  // W3
  const { r: poR } = await waitConf(await router.write.payout([randRef(), QUSDC, recipient, MAINNET_PAYOUT]));
  record("W3", "payout()", poR.status === "success" ? "PASS" : "FAIL", `gas ${poR.gasUsed}, tx ${poR.transactionHash}`);

  // W4 — every line pays FEASIBILITY_RECIPIENT, each with a unique ref.
  const block = await pc.getBlock();
  for (const n of MAINNET_BATCH_SIZES) {
    const refs = Array.from({ length: n }, () => randRef());
    const recips = Array.from({ length: n }, () => recipient);
    const amts = Array.from({ length: n }, () => MAINNET_BATCH_LINE);
    try {
      const { r } = await waitConf(await router.write.batchPayout([randRef(), QUSDC, refs, recips, amts]));
      const share = Number((r.gasUsed * 10_000n) / block.gasLimit) / 100;
      record(
        "W4",
        `batchPayout(${n})`,
        r.status === "success" ? "PASS" : "FAIL",
        `gas ${r.gasUsed} (${share}% of block gas limit), tx ${r.transactionHash}`,
      );
    } catch (e) {
      record("W4", `batchPayout(${n})`, "FAIL", (e as Error).message.slice(0, 120));
    }
  }

  // W5
  const evt = parseAbiItem(
    "event PaymentSettled(bytes32 indexed ref, address indexed payer, address indexed merchant, address token, uint256 amount, uint256 fee)",
  );
  const logs = await pc.getLogs({ address: router.address, event: evt, fromBlock: payR.blockNumber, toBlock: payR.blockNumber });
  const l = logs[0];
  const expFee = (MAINNET_PAY * BigInt(COLLECTION_FEE_BPS)) / 10_000n;
  const okLog = !!l && l.args.ref === ref && l.args.amount === MAINNET_PAY && l.args.fee === expFee;
  record("W5", "Event indexing (getLogs + decode)", okLog ? "PASS" : "FAIL", okLog ? `fee ${l!.args.fee} matches floor(amount*50/10000)` : "event missing or mismatched");
  const routerBal = await qusdc.read.balanceOf([router.address]);
  record("W5", "Router holds no funds", routerBal === 0n ? "PASS" : "FAIL", `balance ${routerBal}`);
  const leftAllowance = await qusdc.read.allowance([me, router.address]);
  record("W5", "Exact approval fully consumed", leftAllowance === 0n ? "PASS" : "WARN", `remaining allowance ${leftAllowance}`);

  // W6 — simulation only, sends nothing.
  try {
    await pc.simulateContract({
      account: owner.account,
      address: router.address,
      abi: router.abi,
      functionName: "pay",
      args: [ref, QUSDC, recipient, MAINNET_PAY],
    });
    record("W6", "Replay protection", "FAIL", "identical pay() did not revert");
  } catch (e) {
    const msg = (e as Error).message;
    record("W6", "Replay protection", msg.includes("AlreadySettled") ? "PASS" : "WARN", msg.includes("AlreadySettled") ? "reverted AlreadySettled" : msg.slice(0, 120));
  }
}

async function main() {
  const configured = hre.network.config.chainId;
  const chain = configured === 1990 ? QIE_MAINNET : undefined;
  const pc = (await hre.viem.getPublicClient(chain ? { chain } : undefined)) as unknown as PublicClient;
  const chainId = configured ?? (await pc.getChainId());
  console.log(`\nTidewire × QIE feasibility — network "${hre.network.name}" (chain ${chainId})\n`);

  await readOnlyChecks(pc, chainId);
  await writeChecks(pc, chainId, chain);

  const fails = results.filter((r) => r.status === "FAIL").length;
  const warns = results.filter((r) => r.status === "WARN").length;
  const verdict = fails > 0 ? "NOT FEASIBLE AS CONFIGURED" : warns > 0 ? "FEASIBLE WITH WARNINGS" : "FEASIBLE";
  const md = [
    `# Tidewire × QIE feasibility report`,
    ``,
    `- Network: ${hre.network.name} (chain ${chainId})`,
    `- Run at: ${new Date().toISOString()}`,
    `- Verdict: **${verdict}** (${fails} fail, ${warns} warn)`,
    ...(feasibilityRouter
      ? [`- Feasibility test router, **not production**: \`${feasibilityRouter}\` (${EXPLORER}/address/${feasibilityRouter})`]
      : []),
    ``,
    `| ID | Check | Status | Detail |`,
    `|---|---|---|---|`,
    ...results.map((r) => `| ${r.id} | ${r.check} | ${r.status} | ${r.detail.replace(/\|/g, "/")} |`),
  ].join("\n");
  writeFileSync(`feasibility-report-${chainId}.md`, md);
  writeFileSync(
    `feasibility-report-${chainId}.json`,
    JSON.stringify({ chainId, verdict, feasibilityRouter: feasibilityRouter ?? null, results }, null, 2),
  );
  console.log(`\nVerdict: ${verdict}. Report written to feasibility-report-${chainId}.md`);
  if (fails > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
