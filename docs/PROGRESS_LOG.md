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

---

## Founder decisions after the doc review — 24 Nov 2026 (docs updated; no code, M0 not started)

Logged here because they change ADRs (SYSTEM_ARCHITECTURE.md says ADR changes must be logged). Who decided: the founder; who wrote the docs: Claude Code.

- **Tooling:** Node `engines ">=22 <25"`, CI on Node 22 and 24; pnpm; **no Docker**: hosted Neon (one dev DB, one test DB), `EMAIL_TRANSPORT=console` in dev. Repo already exists (2 commits, no GitHub remote yet). `tools/qie-probe`, `reference-contracts`, `reference-scripts` stay at the root, excluded from the workspace, lint and typecheck.
- **Environments:** exactly `local` (Hardhat + MockUSDC, interval mining ~1 s, `CONFIRMATIONS=3`) and `production` (QIE Mainnet). No testnet, no staging, no fake demo build. Judges use the live mainnet app with small real amounts: demo business account + funded demo payer wallet created by the founder, and a documented $0.10 test invoice.
- **ADR-005 (new):** capped gas-drip key approved as an explicit exception to "no server key": worker-only, QIE-only, per-drip amount and daily cap as code constants, manual top-up. Added to PRD §6, SYSTEM_ARCHITECTURE §7 and SECURITY T14.
- **ADR-006 (new):** our own Organization/Membership/Invitation/OrgRole tables; Better Auth's organization plugin is not used.
- **ADR-007 (new):** cash-basis ledger: revenue recognised when a payment settles (invoices and payment links); sending or cancelling an invoice posts nothing; outstanding comes from invoice data.
- **ADR-004 (updated):** QUSDC address now stated as confirmed on the explorer and by the measured probe.
- **State machine:** late settlement of an EXPIRED/FAILED payment → UNDER_REVIEW (no ledger until resolved); audited admin exits `accept_as_settled` (→ SETTLED_ON_CHAIN → COMPLETED with ledger) and `mark_failed` (→ FAILED), reason required. PRD module 12 now allows resolving under-review payments.
- **Partial payments:** none in H0 (full outstanding amount only; `PARTIALLY_PAID` stays in the schema for H1; a different on-chain amount → UNDER_REVIEW).
- **Wallet login:** "Continue with QIE Wallet" (SIWE-style) is a real login method in M3; onboarding keeps the built-in wallet as the default. A dev-only injected test wallet (`DEV_TEST_WALLET_ENABLED`) may be used locally if the embedded provider can't use chain 31337; it can never be enabled in production.
- **QIE integrations:** QIE ID adapter in M3; QIEDEX client, swaps, fee top-up and bridge guide in M5b; Oracle REQUIRED in M10 (only the USD estimate hides when stale). Pitch now says "pay people by name (@handle today, QIE ID names as soon as QIE's resolver is available)". "Pay with QIE" is limited to about $130–140 per swap by pool liquidity and the UI must say so.
- **Approved by the founder (24 Nov 2026, after review):**
  - The TRANSFER and INTERNAL_TRANSFER ledger postings and the new accounts `org:transfers_received`, `org:internal_transfers_out`, `org:internal_transfers_in` (PAYMENT_ENGINE.md §5, now marked APPROVED).
  - The receiver-side mirror payment row: `Payment.mirrorOfId String? @unique`, with `ref = keccak256(ref, "mirror")` (added to DATABASE_SCHEMA.md).
  - CI uses a GitHub Actions Postgres service container, not the founder's Neon test database.
  - Any on-chain amount different from the intent goes to UNDER_REVIEW; an accepted under-payment keeps the invoice open; an accepted over-payment marks it PAID.
  - Late settlement applies to CANCELLED, EXPIRED and FAILED payments.
  - A visitor who starts with "Continue with QIE Wallet" must verify an email before creating payments.
  - M0 includes the check of Neon's direct vs pooled connection string for Prisma migrate and pg-boss.
  - M10 stops and asks the founder if the QIE Oracle interface cannot be confirmed.
- **M2 prerequisite is met.** No open founder decisions remain from the doc review.