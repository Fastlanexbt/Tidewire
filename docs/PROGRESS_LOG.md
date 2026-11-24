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

*(M0 was approved and committed by the founder: `b3953b2`.)*

---

## M1 Smart contracts — 24 Nov 2026

Implemented by Claude Code; **not yet reviewed or committed by the founder**. **No transaction was sent to QIE Mainnet and no private key was used**; the only mainnet calls were read-only.

**Done**
- `packages/contracts`: Hardhat 2.29.2 + hardhat-viem, OpenZeppelin 5.1.0, Solidity 0.8.24, optimizer 200, `evmVersion: paris`. `TidewireRouter.sol`, `contracts/test/MockUSDC.sol` and `scripts/feasibility.ts` are **byte-identical** to `reference-contracts/` and `reference-scripts/` (SHA-256 checked; the reference contracts also match the code blocks in BLOCKCHAIN_ARCHITECTURE.md §4.1–4.2). **The contract logic was not changed.**
- Tests: **77 passing** (admin 16, pay 14, payout + batch 14, randomized + gas 2, MockUSDC 2, reentrancy 10, deploy/plan/verify-token 19). Includes the seeded 200-iteration randomized test (quotes equal `floor(a*bps/10000)`; payer Δ = merchant Δ + treasury Δ for pay and payout) and the front-run-resistance test.
- **Coverage gate: `TidewireRouter.sol` 100%**: lines 63/63, statements 53/53, functions 17/17, branches 64/64 (`pnpm contracts:coverage` fails below 100%).
- `scripts/deploy.ts` (+ `lib/deploy-plan.ts`, `lib/deploy-router.ts`): local deploys MockUSDC when `SETTLEMENT_TOKEN` is unset; mainnet is strict (canonical QUSDC only, explicit owner and fee recipient, owner ≠ deployer, one router per chain, 0.05 QIE minimum, 10 s countdown, MockUSDC never deployed). Writes `deployments/{chainId}.json` and generates `packages/chain/src/addresses.ts`.
- `scripts/verify-router.ts` (hardhat-verify with the Blockscout `customChains` entry for `qieMainnet`, `chainId 1990`, `apiURL https://mainnet.qie.digital/api`), `scripts/verify-token.ts` (a `hardhat verify-token <address>` task), `scripts/export-abi.ts` (+ `--check` for CI).
- `packages/chain`: `chains.ts` (qieMainnet 1990, hardhatLocal 31337, nothing else), `clients.ts` (`publicClient()` with `fallback(http(...))`, retries 2, timeout 10 s, tested against real local HTTP servers including a failing first RPC), `explorer.ts`, `deployments.ts`, generated `abi.ts` and `addresses.ts`. Tests: 20.
- Root scripts: `chain:node` (Hardhat node mining every ~1 s: block 0 → 4 in 4 s with no transactions), `contracts:test`, `contracts:coverage`, `contracts:deploy:local`, `contracts:export-abi`. CI now also runs the contract tests, the coverage gate and the ABI check.

**Commands run (real results, Node 24.22.3)**
- `pnpm typecheck` → 8/8 packages · `pnpm lint` → 0 problems · `pnpm format:check` → clean · `pnpm test` → **74 passed in 16 files** · `pnpm contracts:test` → **77 passing** · `pnpm contracts:coverage` → 100% gate OK · `pnpm --filter @tidewire/contracts run export-abi:check` → up to date · `pnpm build` → OK.
- `FEASIBILITY_WRITE=1 hardhat run scripts/feasibility.ts` (in-process) → **FEASIBLE, 0 fail**.
- Read-only mainnet from this package: `feasibility.ts --network qieMainnet` → FEASIBLE WITH WARNINGS (same 2 expected warnings as before: TLOAD unsupported, QUSDC liquidity ≈ $8.9k); `verify-token` on QUSDC `0x3F43…5DA5` → OK; on WUSDC → correctly flagged as not the canonical QUSDC; on an address with no code → flagged.
- Local deploy against the running node: MockUSDC `0x5FbDB2315678afecb367f032d93F642f64180aa3`, router `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` (the standard fresh-Hardhat addresses).

**Gas (local Hardhat, optimizer 200, paris; QIE block gas limit 4,294,967,295)**

| Call | Fresh recipients and treasury (contract test) | Warm balances (feasibility self-test) |
|---|---|---|
| `pay()` | 123,256 | 101,128 |
| `payout()` | 96,905 | 96,677 |
| `batchPayout(10)` | 616,870 | 582,538 |
| `batchPayout(50)` | 2,803,965 | 2,632,377 |
| `batchPayout(200)` | 11,017,705 (0.25% of a block) | 10,157,941 (0.24% of a block) |

The difference is first-time storage writes (zero → non-zero balances) for new recipients and a treasury that holds no tokens yet; both are real cases. `batchPayout(200)` fits comfortably under QIE's block gas limit either way.

**Decisions made (for founder review)**
- **Hardhat 2.29.2 instead of 2.22.17**: the current hardhat-viem / hardhat-verify / network-helpers 2.x releases require Hardhat ≥ 2.26 (peer dependencies are now clean). The monorepo's TypeScript 5.9 is used (not a separate 5.6 pin); ts-node works with it.
- `keccak` and `secp256k1` install scripts are denied in `pnpm-workspace.yaml` (optional native speedups; pure-JS fallbacks work).
- **Added `contracts/test/ReentrantToken.sol`** (test-only malicious ERC-20) and 10 reentrancy tests. Reason: solidity-coverage scores each modifier invocation as a branch, and the `nonReentrant` revert arm of `pay`, `payout` and `batchPayout` can only be hit by a real re-entry attempt; the tests prove the guard blocks all 9 re-entry combinations. This does not touch `TidewireRouter.sol`.
- The deploy script constructs the router with the **deployer as initial owner**, then allowlists the token and starts the two-step ownership transfer (the spec's step 3 said `TidewireRouter(owner, …)`, but then the deployer could not call `setTokenAllowed`). The recorded `constructorArgs` are the exact verification arguments.
- Local deployments: `deployments/31337.json` is gitignored; `addresses.ts` writes `deployBlock: 0` for the local chain (it is ephemeral, so a stale start block would silently skip events). `deployments/1990.json` will be committed after the mainnet deploy.
- `verify-token` is a Hardhat task (`hardhat verify-token <address> --network …`) because `hardhat run` cannot take a positional address.
- `scripts/feasibility.ts` stays byte-identical and is therefore excluded from `tsc`, ESLint and Prettier (it runs under ts-node transpile-only and passes its self-test).
- Tests are split into several `TidewireRouter.*.test.ts` files instead of one, to keep each under ~300 lines.
- Bug found and fixed while testing the deploy script: Hardhat returns the deployer address in lowercase, which would have defeated the mainnet "owner must not be the deployer" check; addresses are now compared in checksum form (unit-tested).

**Known issues / TODO(founder)**
- Mainnet steps are yours (commands given in the M1 report): the write feasibility test, deploying the router, verifying its source, and the owner's `acceptOwnership()`. Record the results here afterwards (router address, tx hashes, whether `hardhat-verify` worked or the manual fallback was needed, confirmation times).
- Reorg/finality behaviour (`CONFIRMATIONS`) is still unmeasured; the write test will record confirmation times.
- `solidity-coverage` measures the instrumented build (higher gas than the figures above, which come from the normal build).

**Suggested commit message:** `feat(m1): TidewireRouter contracts, tests (100% coverage), deploy/verify scripts, chain package`

*(M1 was approved and committed by the founder: `6e5c1df`.)*

---

## M2 Domain core and database — 24 Nov 2026

Implemented by Claude Code; **not yet reviewed or committed by the founder**. No transaction was sent to QIE Mainnet and no private key was used. Neon: the dev database got the migrations and the seed; **every integration test ran only on the test database** (the secrets were never printed).

**Done**
- `packages/db`: `schema.prisma` from DATABASE_SCHEMA §2 (+ the approved `TRANSFER`/`INTERNAL_TRANSFER` kinds and `mirrorOfId`), two migrations (`init`, 26 tables / 16 enums, and the raw-SQL `constraints`), Decimal⇄bigint helpers, `forOrg(client, orgId)` tenant isolation, the raw client behind `@tidewire/db/system`, `createTestDb()`, a wrapper that loads the root `.env` and redacts output.
- `packages/core`: money, invoice totals, authz (permission matrix + `assert`), audit helper, idempotency wrapper, ledger (accounts, `post`, the cash-basis and approved TRANSFER/INTERNAL_TRANSFER postings), and the payment engine: the transition table **as data**, `transition()` (one transaction, `SELECT … FOR UPDATE`, PaymentEvent, AuditLog for user/admin, notify job in the same transaction, chained `complete` for wallet delivery, idempotent replay), pure matching, parent updates (full-outstanding only, `PARTIALLY_PAID` never set), mirror payments, late settlement, admin exits.
- Seed (`pnpm db:seed`), root scripts, turbo `typecheck` now depends on `^typecheck`, CI generates the Prisma client first, lint rule forbidding the raw client outside `core/src/system/**`, tests and the worker.
- Docs updated: DATABASE_SCHEMA (§2 notes, cascade resolution, partial index, tenant isolation, seed), PAYMENT_ENGINE (§3.1 implementation notes, §3.5 limits), ACCOUNT_TYPES §6 status, CLAUDE.md commands, CLAUDE_CODE_PROMPTS Prompt 4.

**Commands run (real results, Node 24.22.3)**
- `pnpm typecheck` → 8/8 · `pnpm lint` → 0 problems · `pnpm format:check` → clean
- `pnpm test` → **406 passed, 0 failed, 30 files, 104 s** (run twice, identical). Per area: core 293 (authz 106, money 47, settlement 41, lifecycle 25, matching 18, ledger 16, idempotency 10, totals 9, transitions 9, seed 6, no-direct-writes 5, index 1) · db 34 (constraints 15, tenant 13, money 5, index 1) · config 52 · chain 20 · web 4 · worker 2 · email 1.
- `pnpm contracts:test` → **81 passing** (77 + 4 new parity tests) · `pnpm contracts:coverage` → 100% gate OK · `export-abi:check` → up to date · `pnpm build` → OK.
- `pnpm db:seed`: with `NODE_ENV=production` → refused; first run seeded "Acme Studio"; second run "already present: nothing to do".
- Forcing `TEST_DATABASE_URL` equal to `DATABASE_URL` → `Refusing to run database tests: TEST_DATABASE_URL points at the same database as DATABASE_URL.`

**Acceptance (M2 prompt)**
- Ledger trigger rejects unbalanced entries; entries/transactions/audit/events are append-only; duplicate idempotency keys cannot double-post (`constraints.test.ts`, `ledger.test.ts`).
- Tenant isolation: every scoped model, child tables via the parent, unknown models refused, cross-org update/delete/upsert cannot touch another org (`tenant.test.ts`; the engine also answers `NotFound` for another org's payment).
- **Two parallel `chainSettled` calls → exactly one ledger transaction** (and one invoice update); also parallel settlements on one invoice cannot lose an update.
- `mulBps` parity: 1,000 random amounts at 50 bps + payout fee + every bps 0…100 on rounding edges, against the compiled router in-process (`MoneyParity.test.ts`).
- A static test fails if any file outside `state-machine.ts` updates a Payment or outside `state-machine-writes.ts` creates one (and no raw SQL writes to `"Payment"`).

**Decisions made (for founder review)**
- **Cascade vs the immutable triggers:** every relation toward an append-only table is `onDelete: Restrict` (`Payment.organization`, `PaymentEvent.payment`, `LedgerAccount.organization`, `AuditLog.organization`/`actor`). The database therefore refuses to delete an organization with history; organizations are suspended, never deleted (as the schema doc already said).
- **`ledger_platform_account` partial unique index** (Postgres treats NULLs as distinct, so the Prisma `@@unique` did not protect platform accounts).
- **Enums one value per line** (Prisma rejects the single-line form in the doc).
- **`mismatch` limited to `AWAITING_FUNDING`/`SETTLING`** instead of `*`. A finished payment is final; a later same-ref event is recorded and ignored. Needs your OK.
- **Single-member organization never needs approval** (nobody else could approve); the requester can never approve their own payout.
- **`adminAccept` only accepts an amount difference**; a different chain, token or receiving wallet can only be marked failed. Ambiguous ChainEvents need `chainEventId`.
- The seed has **no passwords** (Better Auth owns credentials, M3).
- `pnpm test` runs `db:generate` first; `core` tests use `describe.concurrent` because every Neon round trip is ~217 ms.
- The mulBps parity test **transpiles `packages/core/src/money/money.ts` from source** (core is an ES-module package, Hardhat loads tests as CommonJS); it refuses to run if that file ever gains an import.

**Spec risks I want you to look at**
1. **Dust griefing.** A payment's `ref` becomes known the moment the payer sees the intent. Anyone can send a different amount (even 1 unit) with that ref first: the payment goes to `UNDER_REVIEW`, and the real payment that follows is only recorded (`under_review`). An admin can fix it (accept the real event by `chainEventId`), but at scale this is a support burden. The router cannot stop it (same ref with other parameters is allowed by design). Options for H0: accept it, or bind the intent to the payer wallet off-chain before showing the pay button.
2. **INTERNAL_TRANSFER with no single receiving org** is refused by the engine (`internal_receiver_not_found`) *after* the tokens have already moved on chain. The indexer (M6) must catch that error and route the event to `mismatch` so it lands in `UNDER_REVIEW`; otherwise the event would be retried forever. Noted in Prompt 4.
3. **`accept_as_settled` writes the on-chain amount over the quoted amount** (needed so the ledger matches the chain), so the original quote survives only in the PaymentEvent data.
4. No refund flow exists, so an accepted over-payment is only flagged (`overpaidUnits` in the PaymentEvent) for manual follow-up.

**Known issues / TODO(founder)**
- The test database did not exist at first: I created the empty database named in `TEST_DATABASE_URL` using the dev connection (verified empty, then migrated by the test setup).
- Prisma's install scripts are denied in `pnpm-workspace.yaml` (`prisma generate` works without them).
- The DB suites take ~100 s on Neon (CI uses a local Postgres container, so it will be much faster). Locally, keep `describe.concurrent` in new DB tests.
- `ledger_platform_account` is also in the raw migration, but `prisma migrate dev` would not know about it; only use `migrate deploy` (the scripts do) so the hand-written SQL is never regenerated.
- Mainnet steps from M1 are still the founder's.

**Suggested commit message:** `feat(m2): Prisma schema + migrations, tenant isolation, ledger, payment state machine, idempotency, seed`

*(M2 was approved by the founder, with: `onDelete: Restrict` toward append-only tables plus the platform-account partial unique index; `mismatch` only from `AWAITING_FUNDING`/`SETTLING`; `adminAccept` for amount differences only; single-member orgs never need approval and requesters never approve their own payouts; credentials seeded in M3.)*

---

## M2 follow-up: the three spec risks — 24 Nov 2026

Requested by the founder before M3. Implemented by Claude Code; **not yet reviewed or committed**. Supersedes risks 1 to 3 of the M2 entry above (risk 4, no refund flow, stands). No mainnet transaction, no private key.

**1. Dust griefing: a mismatched event never freezes a payment**
- New trigger **`mismatchSeen`** (indexer only, `AWAITING_FUNDING`/`SETTLING`, status unchanged): writes a `PaymentEvent` with `reason='mismatch_seen'` (from = to), once per chain event (replay is a no-op), plus a notify job keyed by the event. It replaces the old `mismatch` → `UNDER_REVIEW`.
- A **matching event that arrives later settles normally**; the stray transfer stays logged and is never revenue.
- New table **`UnmatchedIncoming`** (tenant-scoped, one row per `ChainEvent`): written when a mismatched event (or one ignored because the payment is already settled or under review) delivered money to the merchant's own wallet on an IN payment. A transfer to another wallet, or on an OUT payment, is recorded on the payment but is not "incoming" for the merchant.
- **Ending with mismatches and no match → `UNDER_REVIEW`:** `expire` (system) and `txFailed` (reconciler) each have a second table row that applies only when a `mismatch_seen` event exists (and the plain row only when none does). Reasons `expired_with_mismatches` / `tx_failed_with_mismatches`, `failureCode='settlement_mismatch'`. A payment can no longer end up `EXPIRED`/`FAILED` while hiding money that arrived.
- `matching.ts` now returns `mismatch_seen`; the status table is in PAYMENT_ENGINE §3.1/§3.3.

**2. INTERNAL_TRANSFER with no single receiving org**
- New **`applyChainEvent(ctx, event)`** (`payments/apply-event.ts`), the single entry point for the indexer: records the `ChainEvent` (idempotent), finds the payment by ref, evaluates, applies the transition as the `indexer` actor whatever `ctx.actor` is, marks the event processed, and re-reads once or twice if the payment moved in between. It never throws for a legitimate event.
- A matching INTERNAL_TRANSFER event whose receiver is missing or ambiguous becomes **`settlementBlocked` → `UNDER_REVIEW`** (`failureCode='internal_receiver_not_found'`), result `held_for_review`; replaying the event is an `ignored: under_review` no-op. Works from `AWAITING_FUNDING` and `SETTLING`.
- Hardening: `adminAccept` of an INTERNAL_TRANSFER now also requires a single receiving org (otherwise the books would only get the sending half); once the receiver verifies its wallet, accept works and creates the mirror (tested).

**3. `quotedAmountUnits`**
- `Payment.quotedAmountUnits` (NOT NULL, `CHECK > 0`), set by `createPayment` (a mirror stores what arrived), **immutable by a DB trigger**; `accept_as_settled` overwrites `amountUnits`/`feeUnits`/`netUnits` with the chain values and keeps the quote. Events are matched against the quote.
- Migration `20261124130000_unmatched_and_quoted` (column added nullable, backfilled from `amountUnits`, then `NOT NULL`; trigger; `UnmatchedIncoming` generated by `prisma migrate diff`). Applied to the **test** and **dev** databases; the dev backfill ran on the real seeded payment (0 rows differ); `prisma migrate diff` against the test DB is empty (no drift).

**Commands run (real results, Node 24.22.3)**
- `pnpm typecheck` → 8/8 · `pnpm lint` → 0 problems · `pnpm format:check` → clean
- `pnpm test` → **438 passed, 0 failed, 31 files, 110 s** (was 406/30). New or changed: `apply-event.test.ts` 26 (dust, ends-with-mismatches, INTERNAL_TRANSFER hold, quoted amount), `transitions.test.ts` 10 (exact new table + "mismatch can never change a payable payment"), `state-machine.settlement.test.ts` 43, `matching.test.ts` 18, db `constraints` 17 and `tenant` 14.
- `pnpm contracts:test` → 81 passing · `pnpm contracts:coverage` → 100% gate OK · `export-abi:check` → up to date · `pnpm build` → OK.
- `pnpm db:migrate` (dev) → applied; `db:migrate:status` → "Database schema is up to date!".

**Decisions made (for founder review)**
- Renamed the old `mismatch` trigger rather than overloading it: **`mismatchSeen`** (records) and **`settlementBlocked`** (holds a matching event for review). The old name no longer exists.
- Introduced the **`UnmatchedIncoming`** table because "logged as an unmatched incoming payment for the merchant" needs somewhere merchant-queryable to live. Reasons stored: `settlement_mismatch`, `unexpected_sender`... (the failure code), `ref_reused_after_settlement`, `under_review`. A merchant-facing page for it is not built (a later milestone).
- A payment that ends with mismatches goes to `UNDER_REVIEW` even when the stray was a single unit. That is deliberate (money arrived and nothing matched), but an admin will be asked about every such payment; if that gets noisy in practice the threshold could ignore sub-dust amounts. Not done now.
- `adminAccept` for an INTERNAL_TRANSFER with no receiver is refused (admin can only mark failed until the receiver verifies its wallet).

**Known issues / TODO(founder)**
- The M6 indexer must call `applyChainEvent()` for every router event, and the expiry job must run `expire` for overdue `AWAITING_FUNDING` payments (so mismatched-then-expired payments reach review). Noted in Prompt 4's M2 carry-over.
- `UnmatchedIncoming` has no UI or notification yet beyond the per-event notify job.
- Not covered by a test: an event that matches while the payment is concurrently expiring (the retry-and-re-evaluate branch in `applyChainEvent` is exercised only by its normal path).
- Neon's compute auto-suspends: the first Prisma command after a pause can fail with `P1001`; re-running works.

**Suggested commit message:** `feat(m2): record mismatched events without freezing payments, applyChainEvent, quotedAmountUnits, UnmatchedIncoming`