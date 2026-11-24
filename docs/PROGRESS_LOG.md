# Tidewire progress log

Claude Code appends an entry after every milestone; the founder confirms it.

---

## Mainnet feasibility — measured 24 Nov 2026

Pre-M0 probe in `tools/qie-probe/` (Hardhat 2.22.17, Node 24, read-only on QIE Mainnet; no transactions sent). Reports are in `docs/feasibility/`. Tidewire is mainnet-only (no testnet).

**Local self-test** (`FEASIBILITY_WRITE=1`, Hardhat 31337): FEASIBLE, 0 fail. Gas: `pay` 101,116 · `payout` 96,677 · `batchPayout(10/50/200)` 582,538 / 2,632,365 / 10,157,893 (0.24% of a QIE block). Events decode correctly, router balance stays 0, identical replay reverts `AlreadySettled`.

**Mainnet read-only** (`--network qieMainnet`): FEASIBLE WITH WARNINGS (0 fail, 2 warn).
- Chain 1990 confirmed; block time 3.62 s; block gas limit 4,294,967,295; base fee 1 gwei, gas price 1.125 gwei.
- QUSDC `0x3F43…5DA5` confirmed (symbol QUSDC, 6 decimals, supply 8,929.09); WUSDC supply 8,935.61 (100.07% backing).
- WARN: TLOAD (Cancun) unsupported → keep `evmVersion: "paris"`. PUSH0 is supported.
- WARN: QUSDC liquidity ≈ $8,929 (known business risk).

**RPC + explorer probe** (`rpc-probe.ts`):
- All 5 mainnet RPCs healthy (12/12 methods each); **rpc5 fastest** (median 222 ms vs ~300 ms); no rate limiting on a 20-call parallel burst.
- `eth_getLogs` max span **10,000 blocks** on every RPC (50,000 rejected) → `INDEXER_MAX_RANGE` default 2000, never above 10000.
- Blockscout `/api/v2/stats` and `/api/v2/tokens/…` work; the **Etherscan-style `getabi` API exists**, so `hardhat-verify` with a Blockscout customChain should work (still to be proven on the feasibility test router).

**Decisions recorded:** viem `fallback()` order rpc5, rpc1, rpc2, rpc3, rpc4; `CONFIRMATIONS=3` unchanged (reorg behaviour not yet measured).

**Still open (founder):** run the mainnet write test (tiny amounts, ≤ 1.00 QUSDC cap) and record confirmation times plus the feasibility test router address; attempt `hardhat verify` on that router; confirm the canonical QUSDC with the QIE team (see BLOCKCHAIN_ARCHITECTURE.md §2).