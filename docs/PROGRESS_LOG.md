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

---

## M0 Foundation — 24 Nov 2026

Implemented by Claude Code; **not yet reviewed or committed by the founder** (nothing is committed or staged).

**Done**
- pnpm + Turborepo monorepo: `apps/web` (Next.js 15.5, React 19, Tailwind v4, TypeScript strict), `apps/worker` (tsx), `packages/{core,db,chain,email,config}`, `packages/contracts` (empty until M1). `tools/qie-probe`, `reference-contracts`, `reference-scripts` stay at the root and are outside the workspace, lint, typecheck and format.
- `packages/config`: shared tsconfig base (`strict`, `noUncheckedIndexedAccess`), ESLint flat config, Prettier, and `src/env.ts` (zod) for every variable in CLAUDE.md: separate web-server, worker (adds the worker-only `GAS_DRIP_PRIVATE_KEY`, ADR-005) and client (`NEXT_PUBLIC_*`) schemas. Errors list variable names, never values. Enforced: `DEV_TEST_WALLET_ENABLED` refused in production or on chain 1990; `TEST_DATABASE_URL` must differ from `DATABASE_URL`; `INDEXER_MAX_RANGE` ≤ 10,000; chains limited to 31337 and 1990; mainnet RPC default order rpc5, rpc1, rpc2, rpc3, rpc4; `assertSafeTestDatabase()` ready for M2.
- ESLint: `packages/core` cannot import next, react, `@tidewire/web|worker` or `apps/*`; `parseFloat`, `Number()`, `Math.*`, `toFixed` banned in `packages/core/src/{money,payments,ledger,invoices}`; `any` and `@ts-ignore` banned. These rules are covered by automated tests.
- `apps/web`: placeholder page "Tidewire: coming soon" at `/`, `/api/health` → `{ ok, version, commit }`, env validated at server start (`instrumentation.ts`).
- `apps/worker`: validates its env, logs `worker.started`, heartbeat; indexer and jobs come in M6.
- Root scripts per CLAUDE.md; later-milestone scripts print "not available until Mx" and exit 1. CI (`.github/workflows/ci.yml`) on Node 22 and 24 with a Postgres service container. `.env.example` has every variable.
- No Docker anywhere; `EMAIL_TRANSPORT=console`; `engines ">=22 <25"`.

**Verified locally (Node 24.22.3, pnpm 12.23.0):** typecheck 7/7 packages OK; lint 0 errors / 0 warnings; Prettier clean; **55 tests passed in 11 files**; `next build` OK; `pnpm dev` serves `/` and `/api/health` (200) and the worker starts; a **clean copy** of the repo passes frozen-lockfile install + typecheck + lint + format + test + build.

**Not verified:** Node 22 (not installed here; CI covers it once a GitHub remote exists); the GitHub Actions workflow has never run; `pnpm dev` was run with throwaway placeholder env vars set in the shell, not with the founder's real `.env` (no database is touched in M0).

**Decisions made (for founder review)**
- TypeScript pinned to **5.9.x**, not the 7.0 that pnpm resolved by default (typescript-eslint, Next's TS plugin and Prisma target 5.x; earlier notes already warn about TS 7).
- pnpm 12 blocks dependency build scripts by default; `esbuild`'s install script is **denied** (`allowBuilds: { esbuild: false }` in `pnpm-workspace.yaml`); tsx works without it.
- Vitest 5 with a root `projects` config; the root `package.json` is `"type": "module"`.
- ESLint pinned to 9.x (a 10.x exists; plugin peer ranges target 9). Next's built-in build-time lint is skipped (`eslint.ignoreDuringBuilds`) because lint runs from the root.
- `.gitignore` now also ignores a dotless `/env` file (the founder's secrets file was saved as `env`, not `.env`), `.turbo/` and `*.tsbuildinfo`; `.gitattributes` forces LF.
- Neon: the founder's connection strings are **direct** (no `-pooler` host), so no extra direct-URL variable is needed for Prisma migrate or pg-boss. Recheck if a pooled URL is ever used at runtime.

**Known issues / TODO(founder)**
- The secrets file is named `env`; the app only reads **`.env`**. Rename it.
- Add `BETTER_AUTH_SECRET` and `DATA_ENCRYPTION_KEY` to `.env` (generation command is in `.env.example`); the app refuses to boot without them.
- `next dev` prints the env error and stops but its CLI exits with code 0 (Next's dev launcher); `next start` and the worker exit with code 1.
- `pnpm audit` was not run in M0 (planned for M14).

**Suggested commit message:** `feat(m0): monorepo foundation (pnpm, turborepo, strict TS, env validation, CI)`