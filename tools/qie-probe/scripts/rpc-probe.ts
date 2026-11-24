/**
 * QIE RPC + explorer probe (read-only, no key, no Hardhat network).
 *
 * Tests every public RPC endpoint on QIE Mainnet (rpc1–rpc5) with every JSON-RPC method
 * Tidewire will use, plus the mainnet Blockscout explorer APIs. (Tidewire is mainnet-only.)
 * For each call it records ok / error message / latency.
 *
 * Usage (from tools/qie-probe):
 *   npx ts-node scripts/rpc-probe.ts
 *
 * Output: ../../docs/feasibility/rpc-probe-report.md (+ rpc-probe-report.json)
 */
import { createPublicClient, http, encodeFunctionData, decodeFunctionResult, keccak256, toHex, hexToBigInt, type Hex } from "viem";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const QUSDC = "0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5" as const;
const DEAD = "0x000000000000000000000000000000000000dEaD" as const;
const ONE = "0x0000000000000000000000000000000000000001" as const;
const TRANSFER_TOPIC = keccak256(toHex("Transfer(address,address,uint256)"));
const LOG_WINDOW = 1_000n;
const BURST = 20;
const RANGES = [1_000n, 5_000n, 10_000n, 50_000n, 100_000n, 500_000n];
const RPC_TIMEOUT_MS = 20_000;
const HTTP_TIMEOUT_MS = 20_000;

interface Net {
  name: "qieMainnet";
  chainId: number;
  rpcs: string[];
  explorer: string;
}
const NETS: Net[] = [
  {
    name: "qieMainnet",
    chainId: 1990,
    rpcs: [1, 2, 3, 4, 5].map((i) => `https://rpc${i}mainnet.qie.digital/`),
    explorer: "https://mainnet.qie.digital",
  },
];

const erc20Abi = [
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
] as const;

// ---------------------------------------------------------------------------
// Result types + helpers
// ---------------------------------------------------------------------------
interface Row {
  network: string;
  url: string;
  method: string;
  ok: boolean;
  ms: number;
  detail: string;
}
interface RangeRow {
  network: string;
  url: string;
  filter: string;
  range: string;
  ok: boolean;
  ms: number;
  detail: string;
}
interface BurstRow {
  network: string;
  url: string;
  ok: number;
  failed: number;
  totalMs: number;
  maxMs: number;
  rateLimited: boolean;
  errors: string;
}
interface ExplorerRow {
  network: string;
  endpoint: string;
  ok: boolean;
  status: string;
  ms: number;
  detail: string;
}

const rows: Row[] = [];
const rangeRows: RangeRow[] = [];
const burstRows: BurstRow[] = [];
const explorerRows: ExplorerRow[] = [];

const errMsg = (e: unknown): string => {
  const err = e as { details?: string; shortMessage?: string; message?: string; status?: number };
  const parts = [err.status ? `HTTP ${err.status}` : "", err.details ?? err.shortMessage ?? err.message ?? String(e)];
  return parts.filter(Boolean).join(" ").split("\n")[0]!.slice(0, 180);
};
const isRateLimit = (s: string) => /429|rate|limit|too many|throttl|capacity/i.test(s);
const esc = (s: string) => s.replace(/\|/g, "/").replace(/\r?\n/g, " ");
const short = (url: string) => url.replace("https://", "").replace(".qie.digital/", "");

async function timed<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T; ms: number } | { ok: false; error: string; ms: number }> {
  const t0 = performance.now();
  try {
    const value = await fn();
    return { ok: true, value, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    return { ok: false, error: errMsg(e), ms: Math.round(performance.now() - t0) };
  }
}

// ---------------------------------------------------------------------------
// RPC probe for one endpoint
// ---------------------------------------------------------------------------
interface LogLike {
  transactionHash: Hex;
}
// A tx hash per network, shared across endpoints so every RPC gets a receipt test even when its
// own getLogs call failed.
const sampleTx: Record<string, Hex | undefined> = {};

async function probeRpc(net: Net, url: string) {
  const client = createPublicClient({ transport: http(url, { timeout: RPC_TIMEOUT_MS, retryCount: 0 }) });
  // Raw JSON-RPC so we test exactly the method names the app relies on.
  const rq = (method: string, params: unknown[] = []) => client.request({ method, params } as never) as Promise<unknown>;
  const add = (method: string, r: Awaited<ReturnType<typeof timed>>, detail: (v: unknown) => string) =>
    rows.push({
      network: net.name,
      url,
      method,
      ok: r.ok,
      ms: r.ms,
      detail: r.ok ? detail(r.value) : r.error,
    });

  console.log(`\n== ${net.name} ${url}`);

  // eth_chainId
  const cid = await timed(() => rq("eth_chainId"));
  if (cid.ok && Number(cid.value as Hex) !== net.chainId) {
    rows.push({ network: net.name, url, method: "eth_chainId", ok: false, ms: cid.ms, detail: `WRONG chain ${Number(cid.value as Hex)}` });
  } else {
    add("eth_chainId", cid, (v) => `${Number(v as Hex)}`);
  }

  // eth_blockNumber
  const bn = await timed(() => rq("eth_blockNumber"));
  add("eth_blockNumber", bn, (v) => `${hexToBigInt(v as Hex)}`);
  const head = bn.ok ? hexToBigInt(bn.value as Hex) : undefined;

  // eth_getBlockByNumber(latest)
  const blk = await timed(() => rq("eth_getBlockByNumber", ["latest", false]));
  add("eth_getBlockByNumber(latest)", blk, (v) => {
    const b = v as { number: Hex; gasLimit: Hex; baseFeePerGas?: Hex; transactions: unknown[]; timestamp: Hex };
    return `#${hexToBigInt(b.number)}, gasLimit ${hexToBigInt(b.gasLimit)}, baseFee ${
      b.baseFeePerGas ? hexToBigInt(b.baseFeePerGas) : "none"
    }, ${b.transactions.length} txs, ts ${hexToBigInt(b.timestamp)}`;
  });

  // eth_gasPrice
  add("eth_gasPrice", await timed(() => rq("eth_gasPrice")), (v) => `${hexToBigInt(v as Hex)} wei`);

  // eth_feeHistory
  add("eth_feeHistory", await timed(() => rq("eth_feeHistory", ["0x5", "latest", [25, 50, 75]])), (v) => {
    const f = v as { baseFeePerGas?: Hex[]; reward?: Hex[][]; gasUsedRatio?: number[] };
    const base = f.baseFeePerGas?.[f.baseFeePerGas.length - 1];
    return `baseFee(next) ${base ? hexToBigInt(base) : "n/a"}, reward rows ${f.reward?.length ?? 0}, gasUsedRatio[0] ${
      f.gasUsedRatio?.[0] ?? "n/a"
    }`;
  });

  // eth_maxPriorityFeePerGas
  add("eth_maxPriorityFeePerGas", await timed(() => rq("eth_maxPriorityFeePerGas")), (v) => `${hexToBigInt(v as Hex)} wei`);

  // eth_getCode / eth_call (QUSDC)
  add("eth_getCode(QUSDC)", await timed(() => rq("eth_getCode", [QUSDC, "latest"])), (v) => `${((v as Hex).length - 2) / 2} bytes`);
  for (const fn of ["symbol", "decimals"] as const) {
    const data = encodeFunctionData({ abi: erc20Abi, functionName: fn });
    add(`eth_call(QUSDC.${fn}())`, await timed(() => rq("eth_call", [{ to: QUSDC, data }, "latest"])), (v) =>
      String(decodeFunctionResult({ abi: erc20Abi, functionName: fn, data: v as Hex })),
    );
  }

  // eth_estimateGas (plain value transfer, 0 value, from an address with no key)
  add(
    "eth_estimateGas(transfer)",
    await timed(() => rq("eth_estimateGas", [{ from: DEAD, to: ONE, value: "0x0" }])),
    (v) => `${hexToBigInt(v as Hex)} gas`,
  );

  // eth_getLogs over the last 1,000 blocks
  let logs: LogLike[] = [];
  if (head !== undefined) {
    const filter = { address: QUSDC, topics: [TRANSFER_TOPIC] };
    const label = "eth_getLogs(QUSDC Transfer, 1k blocks)";
    const r = await timed(() =>
      rq("eth_getLogs", [{ ...filter, fromBlock: toHex(head - LOG_WINDOW), toBlock: toHex(head) }]),
    );
    add(label, r, (v) => `${(v as unknown[]).length} logs`);
    if (r.ok) logs = r.value as LogLike[];
  } else {
    rows.push({ network: net.name, url, method: "eth_getLogs", ok: false, ms: 0, detail: "skipped: no head block" });
  }
  if (logs[0] && !sampleTx[net.name]) sampleTx[net.name] = logs[0].transactionHash;

  // If no Transfer in the window, find any recent tx by scanning back a few hundred blocks.
  if (!sampleTx[net.name] && head !== undefined) {
    for (let i = 0n; i < 300n && !sampleTx[net.name]; i++) {
      const b = await timed(() => rq("eth_getBlockByNumber", [toHex(head - i), false]));
      if (!b.ok) break;
      const txs = (b.value as { transactions: Hex[] }).transactions;
      if (txs.length) sampleTx[net.name] = txs[0];
    }
  }

  // eth_getTransactionReceipt
  const txHash = logs[0]?.transactionHash ?? sampleTx[net.name];
  if (txHash) {
    add(`eth_getTransactionReceipt`, await timed(() => rq("eth_getTransactionReceipt", [txHash])), (v) => {
      const rc = v as { status: Hex; blockNumber: Hex; gasUsed: Hex; logs: unknown[] } | null;
      return rc
        ? `${txHash.slice(0, 10)}… status ${rc.status}, block ${hexToBigInt(rc.blockNumber)}, gasUsed ${hexToBigInt(rc.gasUsed)}, ${rc.logs.length} logs${
            logs[0] ? "" : " (tx from block scan, not logs)"
          }`
        : `null receipt for ${txHash}`;
    });
  } else {
    rows.push({ network: net.name, url, method: "eth_getTransactionReceipt", ok: false, ms: 0, detail: "skipped: no tx hash found in last 300 blocks" });
  }

  // Burst: 20 parallel eth_blockNumber
  const t0 = performance.now();
  const burst = await Promise.all(Array.from({ length: BURST }, () => timed(() => rq("eth_blockNumber"))));
  const errs = burst.filter((b) => !b.ok).map((b) => (b as { error: string }).error);
  const uniqErrs = [...new Set(errs)];
  burstRows.push({
    network: net.name,
    url,
    ok: burst.filter((b) => b.ok).length,
    failed: errs.length,
    totalMs: Math.round(performance.now() - t0),
    maxMs: Math.max(...burst.map((b) => b.ms)),
    rateLimited: errs.some(isRateLimit),
    errors: uniqErrs.join("; ").slice(0, 200),
  });

  // getLogs max range: address-filtered (what the indexer does) and unfiltered (worst case)
  if (head !== undefined) {
    const series: { label: string; filter: Record<string, unknown> }[] = [
      { label: "QUSDC address + Transfer topic", filter: { address: QUSDC, topics: [TRANSFER_TOPIC] } },
      { label: "no filter", filter: {} },
    ];
    for (const s of series) {
      for (const range of RANGES) {
        if (head < range) {
          rangeRows.push({ network: net.name, url, filter: s.label, range: range.toString(), ok: false, ms: 0, detail: "chain shorter than range" });
          break;
        }
        const r = await timed(() => rq("eth_getLogs", [{ ...s.filter, fromBlock: toHex(head - range), toBlock: toHex(head) }]));
        rangeRows.push({
          network: net.name,
          url,
          filter: s.label,
          range: range.toString(),
          ok: r.ok,
          ms: r.ms,
          detail: r.ok ? `${(r.value as unknown[]).length} logs` : r.error,
        });
        if (!r.ok) break;
      }
    }
  }

  for (const r of rows.filter((x) => x.url === url)) console.log(`  ${r.ok ? "ok " : "ERR"} ${r.method} ${r.ms}ms ${r.detail}`);
}

// ---------------------------------------------------------------------------
// Explorer (Blockscout) probe
// ---------------------------------------------------------------------------
async function probeExplorer(net: Net) {
  const endpoints = [
    `/api/v2/stats`,
    `/api/v2/tokens/${QUSDC}`,
    // Etherscan-style API that hardhat-verify uses. QUSDC is verified, so this should return its ABI.
    `/api?module=contract&action=getabi&address=${QUSDC}`,
  ];

  for (const ep of endpoints) {
    const url = net.explorer + ep;
    const t0 = performance.now();
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS), headers: { accept: "application/json" } });
      const ms = Math.round(performance.now() - t0);
      const text = await res.text();
      let detail: string;
      let ok = res.ok;
      try {
        const j = JSON.parse(text) as Record<string, unknown>;
        if (ep.startsWith("/api/v2/stats")) {
          detail = `avg block time ${j.average_block_time} ms, total blocks ${j.total_blocks}, total txs ${j.total_transactions}, tx today ${
            j.transactions_today
          }, gas prices ${JSON.stringify(j.gas_prices)}`;
        } else if (ep.startsWith("/api/v2/tokens")) {
          detail = `name ${j.name}, symbol ${j.symbol}, decimals ${j.decimals}, holders ${j.holders ?? j.holders_count}, supply ${j.total_supply}, type ${j.type}`;
        } else {
          const result = String(j.result ?? "");
          const hasAbi = result.trim().startsWith("[");
          ok = res.ok && j.status === "1";
          detail = `status ${j.status}, message "${j.message}", ${hasAbi ? `ABI returned (${JSON.parse(result).length} entries)` : `result: ${result.slice(0, 80)}`}`;
        }
      } catch {
        ok = false;
        detail = `non-JSON response: ${text.slice(0, 100)}`;
      }
      explorerRows.push({ network: net.name, endpoint: `GET ${ep}`, ok, status: String(res.status), ms, detail });
    } catch (e) {
      explorerRows.push({
        network: net.name,
        endpoint: `GET ${ep}`,
        ok: false,
        status: "-",
        ms: Math.round(performance.now() - t0),
        detail: errMsg(e),
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
function median(xs: number[]) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function report(): string {
  const out: string[] = [];
  out.push(`# QIE RPC + explorer probe`, ``, `- Run at: ${new Date().toISOString()}`, `- Script: \`tools/qie-probe/scripts/rpc-probe.ts\` (read-only, no key)`, ``);

  for (const net of NETS) {
    const netRows = rows.filter((r) => r.network === net.name);
    const methods = [...new Set(netRows.map((r) => r.method))];
    out.push(`## ${net.name} (chain ${net.chainId})`, ``);

    // Health summary
    out.push(`### Endpoint health`, ``, `| Endpoint | Methods OK | Median latency | Burst ${BURST}× ok/fail | Burst total | Rate limited? | Max getLogs range (filtered / unfiltered) |`, `|---|---|---|---|---|---|---|`);
    for (const url of net.rpcs) {
      const rs = netRows.filter((r) => r.url === url);
      const okN = rs.filter((r) => r.ok).length;
      const b = burstRows.find((x) => x.url === url);
      const maxRange = (filter: string) =>
        rangeRows
          .filter((x) => x.url === url && x.filter === filter && x.ok)
          .map((x) => Number(x.range))
          .reduce((a, c) => Math.max(a, c), 0);
      const filters = [...new Set(rangeRows.filter((x) => x.url === url).map((x) => x.filter))];
      out.push(
        `| ${short(url)} | ${okN}/${rs.length} | ${median(rs.filter((r) => r.ok).map((r) => r.ms))} ms | ${b ? `${b.ok}/${b.failed}` : "-"} | ${
          b ? `${b.totalMs} ms` : "-"
        } | ${b ? (b.rateLimited ? "**YES**" : b.failed ? "errors (see below)" : "no") : "-"} | ${filters.map((f) => maxRange(f).toLocaleString("en-US")).join(" / ") || "-"} |`,
      );
    }
    out.push(``);

    // Method × endpoint matrix
    out.push(`### Method results (latency, ✅ ok / ❌ error)`, ``, `| Method | ${net.rpcs.map(short).join(" | ")} |`, `|---|${net.rpcs.map(() => "---").join("|")}|`);
    for (const m of methods) {
      const cells = net.rpcs.map((u) => {
        const r = netRows.find((x) => x.url === u && x.method === m);
        return r ? `${r.ok ? "✅" : "❌"} ${r.ms} ms` : "-";
      });
      out.push(`| ${m} | ${cells.join(" | ")} |`);
    }
    out.push(``);

    // Details
    out.push(`### Details`, ``, `| Endpoint | Method | OK | Latency | Detail / error |`, `|---|---|---|---|---|`);
    for (const r of netRows) out.push(`| ${short(r.url)} | ${r.method} | ${r.ok ? "ok" : "**error**"} | ${r.ms} ms | ${esc(r.detail)} |`);
    out.push(``);

    // Burst
    out.push(`### Burst: ${BURST} parallel eth_blockNumber`, ``, `| Endpoint | OK | Failed | Total | Slowest call | Rate limited | Errors |`, `|---|---|---|---|---|---|---|`);
    for (const b of burstRows.filter((x) => x.network === net.name))
      out.push(`| ${short(b.url)} | ${b.ok} | ${b.failed} | ${b.totalMs} ms | ${b.maxMs} ms | ${b.rateLimited ? "**YES**" : "no"} | ${esc(b.errors) || "-"} |`);
    out.push(``);

    // Ranges
    out.push(`### eth_getLogs range test`, ``, `| Endpoint | Filter | Range (blocks) | OK | Latency | Detail / error |`, `|---|---|---|---|---|---|`);
    for (const r of rangeRows.filter((x) => x.network === net.name))
      out.push(`| ${short(r.url)} | ${r.filter} | ${Number(r.range).toLocaleString("en-US")} | ${r.ok ? "ok" : "**error**"} | ${r.ms} ms | ${esc(r.detail)} |`);
    out.push(``);

    // Explorer
    out.push(`### Explorer (${net.explorer})`, ``, `| Endpoint | OK | HTTP | Latency | Detail |`, `|---|---|---|---|---|`);
    for (const e of explorerRows.filter((x) => x.network === net.name))
      out.push(`| \`${e.endpoint}\` | ${e.ok ? "ok" : "**error**"} | ${e.status} | ${e.ms} ms | ${esc(e.detail)} |`);
    out.push(``);
  }
  return out.join("\n");
}

async function main() {
  for (const net of NETS) {
    for (const url of net.rpcs) await probeRpc(net, url); // sequential: don't let one endpoint's burst skew another
    await probeExplorer(net);
  }
  const outDir = path.resolve(__dirname, "../../../docs/feasibility");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "rpc-probe-report.md"), report());
  writeFileSync(
    path.join(outDir, "rpc-probe-report.json"),
    JSON.stringify({ runAt: new Date().toISOString(), rows, burstRows, rangeRows, explorerRows }, null, 2),
  );
  console.log(`\nReport written to ${path.join(outDir, "rpc-probe-report.md")}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
