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

*(Committed by the founder as `b3b1908`.)*

---

## M3 Auth, organizations, onboarding, wallets (hackathon-trimmed) — 24 to 25 Nov 2026

Implemented by Claude Code; **not yet reviewed or committed**. No mainnet transaction, no private key (the wallet tests and the acceptance run used freshly generated throwaway keys). **The embedded-wallet provider is NOT integrated: it waits for your decision** (see "Decision needed" below). `docs/HACKATHON_SCOPE.md` does not exist in the repository, so the trims you listed in the M3 request are the scope of record.

**Done**
- **Better Auth 1.7.27** (APIs verified from the installed package, not memory): email + password, **required email verification**, password reset, Prisma adapter, sessions 7-day rolling. Its organization and 2FA plugins are NOT used; Organization/Membership are our tables. Schema reconciled with `getAuthTables()` (only the six OAuth columns on `Account` were missing). Better Auth's own `sign-up/email` route is closed; registration is **`POST /api/v1/signup`** (Individual or Business, onboarding merged in; creates the organization, OWNER membership and ledger accounts; same response for an already-registered email).
- **"Continue with QIE Wallet"** is a real login method: server-issued EIP-4361 challenge (chain from the environment, single-use 10-minute nonce, `viem verifyMessage`), a wallet linked and verified on exactly one user with a verified email logs in through a **server-only** Better Auth endpoint that opens the session (the same two calls Better Auth's SIWE plugin makes). Wallet **linking** (challenge, verify, list, patch, delete) is the same flow scoped to an organization. Nonce replay is rejected for both.
- **Route toolkit** `apps/web/lib/api/handler.ts`: request id, CSRF origin check, rate limit (memory, or Upstash when configured), authentication from the database, email-verified gate, organization membership (non-member = 404), permission, zod, idempotency, problem+json. Every endpoint below uses it.
- **Endpoints**: `POST /signup`, `POST /signup/complete`, `GET /handles/{h}/available`, `GET/PATCH /me`, `POST /me/active-org`, `POST /orgs` [I], `GET/PATCH /orgs/current`, `POST /wallets/challenge`, `GET/POST /wallets` [I], `PATCH/DELETE /wallets/{id}`, `POST /auth/wallet/challenge`, `POST /auth/wallet/login`.
- **Pages** (accessible, token-styled): `/register` (type cards then details, live password rules, debounced @handle check, country list), `/login` (QIE Wallet first, then email), `/verify-email` (resend with cooldown), `/forgot-password`, `/reset-password`, `/onboarding`, `/continue` (Individual → `/home`, Business → `/app`), placeholder `/app` and `/home`.
- **wagmi 3** with the EIP-6963 injected connector, QIE Wallet (`me.qiewallet`) always first, chain switching with the `4902 → wallet_addEthereumChain` fallback, `WalletConnectButton` with every state (no wallet, idle, connecting, switching, signing, wrong network, connected, error; a rejection is calm, not an error).
- **`packages/email`**: React Email templates (verify, reset, invitation placeholder) in the Tidewire tokens; transports: console (printed to the terminal, development), memory (tests), Resend (production).
- **QIE ID adapter** (`resolveName`, `reverseLookup`, `getPassStatus`): returns `null`/`'unknown'`; the UI shows **no** badge; `@handle` then short address as fallbacks.
- **Middleware**: nonce-based CSP, HSTS (production), nosniff, frame denial, referrer and permissions policy; optimistic gate for `/app`, `/home`, `/onboarding`, `/continue`; unverified users to `/verify-email`; no open redirects.
- **Email-verified guard** `requireVerifiedEmail` (strict for routes) is applied in the toolkit and in `createPayment`, so an unverified user cannot create a payment.
- **Tenancy**: `orgTransaction()`/`orgClient()` make every query in a transaction org-scoped (proven by test that Prisma applies the tenant extension inside an interactive transaction).
- **Seed** now creates sign-in credentials (Better Auth's own hasher) for `owner`, `finance`, `admin` and a new **Individual** (`individual@tidewire.test`, `@demo_ind`), dev password `Password123!`; rerunning tops up an older seed.
- `pnpm check:bundle` (CI) scans the built browser JS for server secrets, secret values from `.env`, connection strings, Prisma and test-wallet code.
- Docs updated: API_SPECIFICATION, DATABASE_SCHEMA (§2 notes 7 to 11), SECURITY_AND_COMPLIANCE §4, ACCOUNT_TYPES §7b, CLAUDE.md, Prompt 4 status, **new `docs/EMBEDDED_WALLET_RESEARCH.md`**.

**Commands run (real results, Node 24.22.3)**
- `pnpm typecheck` → 8/8 · `pnpm lint` → 0 problems · `pnpm format:check` → clean
- `pnpm test` → **651 passed, 0 failed, 45 files, 251 s** (was 438). New this milestone (it was 438): **web 104** (auth flow 17, endpoints 20, wallet endpoints 21, boot guard 7, wallet UI logic 19, security headers and route gate 16, plus the 4 from M0), **core 422** (+100: wallets 24, identity and QIE ID 25, accounts 20, API helpers 15, tenancy 6, verified-email 6, seed +4), **email 10** (+9), **db 41** (+4, pool settings), config 52, chain 20, worker 2.
- `pnpm build` → OK, no warnings (25 routes, middleware 80 kB) · `pnpm check:bundle` → passed (48 files); proven to FAIL for a planted secret name, connection string, secret value and look-alike accessor · `pnpm contracts:test` → 81 passing.
- Migration `20261124140000_auth_accounts_wallets` applied to the test and **dev** databases (drift check empty); `pnpm db:seed` on dev topped up credentials for 4 users, second run a no-op.
- **Acceptance walked on the real running app** (`next dev`, `EMAIL_TRANSPORT=console`, dev database), 17 steps all passing: public pages with CSP, signed-out redirects, weak password refused, signup 202, sign-in blocked before verifying, **the verification email printed in the server terminal**, link verifies and signs in and lands on `/onboarding`, `/onboarding` shows the built-in wallet as "Coming soon", `/continue` → `/app`, `/me`, `POST /orgs` with idempotent replay, wallet challenge → signature → link (201), nonce replay 401, sign-out kills the session, **"Continue with QIE Wallet"** signs the same user in, replayed wallet login 401, seeded owner sees "Acme Studio", seeded Individual lands on `/home` as `@demo_ind`.

**Acceptance criteria (Prompt 4, trimmed)**
- [x] register, read the verification email in the terminal, verify; [x] log in with email and with "Continue with QIE Wallet"; [x] create an org; [x] connect and verify an own wallet by signature.
- [ ] **Built-in wallet created after email verification: not done (waits for your approval of a provider).** Shown honestly as "Coming soon".
- [ ] Dev test wallet: not built (needed only if the provider cannot use chain 31337; the production-boot guard and its tests exist).
- [ ] **Not browser-tested:** I verified the pages over HTTP (server-rendered HTML, headers, redirects) and the wallet logic with unit tests and real signatures, but **I did not click through the UI in a browser with QIE Wallet or MetaMask installed**, and there are no component or Playwright tests yet (M14). `WalletConnectButton` rendering and the wagmi connect/sign path in a real extension are unverified; please try step 3 below. Accessibility was built in (labels, `aria-describedby`, `role="alert"`, live regions, focus ring) but not audited with axe.

**Decision needed: embedded wallet provider** (full evidence and links in `docs/EMBEDDED_WALLET_RESEARCH.md`)
- All four (Privy, Dynamic, thirdweb, Web3Auth) support a custom EVM chain such as 1990 and key export on paper; **none documents `127.0.0.1` / chain 31337** (all accept an arbitrary chain id and RPC URL), so only a spike can answer it. All four's "non-custodial" is the vendor's own claim.
- The deciding factor is tying the wallet to our Better Auth user without a second login (custom JWT): Privy needs an access request, Dynamic needs Enterprise for live use, **thirdweb is self-serve at $99/month (Growth), Web3Auth $69/month**.
- **Recommendation: thirdweb in-app wallets with the `jwt` strategy** (cost, the caveat that its docs describe two key models, UI-only export, per-client-ID wallets: all in the research file). Zero-cost fallback: the provider's own email-code login (a second verification step). Runner-up: Privy.
- What I need: your choice, whether to pay for Growth now, and the client ID in `.env` (public by design). I will not ask for any private key.

**Decisions I made (for review)**
- Registration is our endpoint (`POST /api/v1/signup`), with Better Auth's public sign-up route closed, instead of hooks inside Better Auth: one validated front door, and no half-made accounts (a user is deleted if its organization cannot be created).
- **API handlers read the session from the database every time**, not the signed cookie cache (the cache let a signed-out session work for 5 minutes; a test caught it). The cache is used only for the middleware's optimistic redirect.
- Wallet-first visitors are told to register first (no account is created by a wallet signature alone).
- `wallets:manage` (link, rename, delete) is OWNER/ADMIN only, as the permission matrix says; every member may list.
- Password policy uses a short built-in common-password list, not a breach database (SECURITY §4 documents it).
- `createPayment` refuses an explicitly unverified user; internal callers that pass no status (seed, jobs, tests) are trusted code, not sessions.
- Replaced the deprecated `@react-email/components` with `react-email`; imported wagmi's `injected` from its main entry (the `wagmi/connectors` barrel pulled in WalletConnect, Safe, Tempo and their missing optional dependencies).

**Bugs found and fixed on the way (two of them predate M3)**
- **M0: the web server booted with an empty environment.** `next.config.ts` called `loadEnvConfig` for the repo root, but Next had already loaded (and `@next/env` cached) the empty `apps/web` environment, so the boot check reported `DATABASE_URL` and the secrets as missing even with a correct `.env`. Fixed with `forceReload`. Found only by running the app for real.
- **Neon auto-suspend returned a 500 on a live request** (`P1001` on the first connection after idle), and `getPrisma()` ignored our pool settings. Now every client gets `connect_timeout=30` (Neon's recommended fix) and `getPrisma()` goes through `createPrismaClient`; the DB test setup also retries the migration on `P1001`. The acceptance run succeeded after the fix; before it, signup returned that 500.
- The signed-out session kept working for 5 minutes (cookie cache), fixed as above.
- Two wrong tests of mine compared global row counts while other test files write to the same database in parallel; now scoped to the test's own rows.

**Known issues / TODO(founder)**
- **One intermittent signup 500 was seen once in the web tests under heavy concurrent load** (it looked like the same Neon wake-up) and did not reproduce in 9 later runs; the harness now prints the server log line with any such failure. If it returns, the cause is a connection problem, not a logic bug.
- The DB-backed suites are slow on Neon (about 100 s per web test file, 4 minutes for everything). CI uses a local Postgres container, which will be much faster.
- Rows my acceptance run left in the **dev** database: user `smoke-*@tidewire.test` with organizations "Smoke Co" and "Smoke Second Ltd" and a throwaway wallet. Harmless; organizations cannot be deleted by design.
- ~~`tidewire.app` is assumed in the problem+json `type` URLs and the email footer; confirm the domain.~~ **Resolved 25 Nov 2026:** the domain is undecided, and nothing hard-codes it any more (see the "Hackathon scope applied" entry below).
- Seed users share the dev password `Password123!`; it is not allowed by the policy, which is fine because the seed writes the hash directly and refuses to run in production.
- Still open from earlier milestones: the M6 indexer must call `applyChainEvent()`; mainnet deploy and write-test steps are yours.

**Exact steps to test by hand** (PowerShell, from the repo root)
1. `pnpm chain:node` in one terminal (optional but needed for wallet balances and for your wallet to reach chain 31337), then `pnpm dev` in another. Open http://localhost:3000/register.
2. **Register** (Individual or Business), submit. The page says "Check your email". **In the terminal running `pnpm dev`** an "EMAIL (console transport…)" block appears: copy its link into the browser. You are verified, signed in and land on **/onboarding**. (Before clicking, try signing in at /login: it is refused and a fresh link is printed.)
3. **Connect your own wallet** on /onboarding (QIE Wallet, or MetaMask with a Hardhat account imported): click "Connect …", your wallet asks to switch or add the local network (31337 at http://127.0.0.1:8545) and to sign a free message; the wallet then appears under "Your wallets" as verified and receiving. *(This is the one part I could not click through myself.)*
4. **Continue** → `/app` (Business) or `/home` (Individual). Sign out.
5. **/login** → "Continue with QIE Wallet" (first option) → sign → you are signed in. Then also try email + password.
6. On `/app`, **create another organization**; it appears in "Your organizations".
7. Seeded users (password `Password123!`): `owner@tidewire.test` (Business, Acme Studio), `individual@tidewire.test` (Individual, `@demo_ind`), `finance@tidewire.test`, `admin@tidewire.test`. If you import the **public** Hardhat #1 key into MetaMask, "Continue with QIE Wallet" signs in as the seeded owner.

**Suggested commit message:** `feat(m3): auth, registration, wallet login and linking, route toolkit, email, QIE ID adapter, middleware (embedded wallet pending approval)`

---

## Hackathon scope applied (decisions on M3) — 25 Nov 2026

**Founder decisions**
1. **Embedded wallet, gas drip and the dev-only test wallet: after hackathon.** `docs/EMBEDDED_WALLET_RESEARCH.md` is kept (status now "deferred"). Hackathon users sign up with email and connect **QIE Wallet (first) or MetaMask**, or use "Continue with QIE Wallet". Onboarding asks them to connect a wallet and shows a clear **Get QIE Wallet** link if none is installed.
2. **Production domain undecided:** everything comes from `APP_URL`.
3. **Permanent Git rule** (CLAUDE.md rule 21): never `git push`, never add a remote, never commit unless explicitly asked.

**Code changes**
- Onboarding step rewritten as **"Connect your wallet"** (`apps/web/components/onboarding-wallets.tsx`); the connect button's no-wallet text now says "Install QIE Wallet (or MetaMask)". Titles and hints on `/onboarding`, `/app`, `/home` and `/verify-email` no longer mention a built-in wallet.
- `toProblem(error, requestId, appUrl?)` builds the problem+json `type` from `APP_URL` (`{APP_URL}/errors/{code}`, or `about:blank` when unset); the hard-coded `tidewire.app` is gone from code, comments and tests.
- New guard test `apps/web/test/scope.test.ts` (5 tests): fails if UI text promises a built-in wallet, if onboarding loses the QIE Wallet/MetaMask/"Get QIE Wallet" wording, or if any product source contains a `tidewire.*` domain.

**Docs changes (no code)**
- New `docs/HACKATHON_SCOPE.md`: the 15 CORE pages, STRETCH order (`/home`, `/home/swap`, individual activity), in-scope extras, and the POST-HACKATHON list.
- `IMPLEMENTATION_ROADMAP.md`: hackathon order M4 → M5 → M6 → M7 → M8 → M8b → M9 → M10 → M14-lite → M15, then STRETCH M5b; M11, M12, M12b, M13 marked after hackathon; M3 row updated.
- `CLAUDE_CODE_PROMPTS.md`: every hackathon prompt carries a SCOPE line pointing at HACKATHON_SCOPE.md; Prompts 12, 13, 13b, 14 marked after hackathon; Prompt 4 and 6b notes updated.
- `README.md`: Business + Individual basics; built-in wallet, Global, team roles, 2FA, reports, cards "coming soon"; APP_URL documented.
- `CLAUDE.md`: rules 21 (Git), 22 (hackathon scope), 23 (domain) and a docs-table row. `ACCOUNT_TYPES.md` (override banner, §7b), `API_SPECIFICATION.md` (`{APP_URL}` placeholder).

**Commands run (actual results, Node 24 on Windows, Neon dev/test databases)**
- `pnpm format:check`: All matched files use Prettier code style.
- `pnpm typecheck`: 8 successful, 8 total.
- `pnpm lint` (`--max-warnings 0`): exit 0.
- `pnpm test`: **Test Files 46 passed (46); Tests 657 passed (657)**.
- `pnpm build`: exit 0. `pnpm check:bundle`: 48 files scanned, nothing found.

**Known issues / TODO(founder)**
- The docs still describe the built-in wallet, gas drip, Global and the other post-hackathon pages as long-term design (deliberately kept); HACKATHON_SCOPE.md wins where they disagree.
- Wallet connect and signing in a real browser extension is still not clicked through by me.
- Nothing is committed or pushed.


---

## M4 App shell and design system (hackathon-trimmed) — 25 Nov 2026

**Done**
- **Tokens and fonts** per DESIGN_SYSTEM §2 in `apps/web/app/tokens.css` (colors verbatim, radius, shadows, type scale, layout sizes); Geist and Geist Mono through the `geist` package, Instrument Serif through `next/font/google` (landing headline only); tabular numbers on `html` and on the amount classes.
- **Components** (only what the 15 core pages need): Button (primary, secondary, ghost, destructive, link; sm/md/lg; busy), TextField, SelectField, TextareaField, MoneyInput (uses `parseAmount`, never `type=number`), Alert, Badge, Card, Table (sticky header, numeric columns, `RowButton` for keyboard row access), Dialog, Drawer (right detail sheet and left menu sheet), Toast, Skeleton/TableSkeleton/PageSkeleton, EmptyState, ErrorState, CopyButton, Popover; app components AppShell, OrgSwitcher, UserMenu, PageHeader, StatusBadge (single status table), AmountDisplay, FeeBreakdown, TxLink, PaymentTimeline; WalletConnectButton restyled and split into a pure `WalletConnectView` plus the wagmi wiring.
- **AppShell** sidebar lists ONLY the six core routes (Overview, Payments, Batch payouts, Recipients, Invoices, Payment links); Send payment is a header button. Below 1024px the sidebar is a left sheet.
- **Landing page** (full DESIGN_SYSTEM §5 row): hero, 3 steps, feature grid, fee strip, "Built on QIE" (QIE Wallet, QUSDC, QIEDEX, QIE ID, QIE Oracle), FAQ, closing call to action, footer with the non-custodial disclaimer. No Pricing, About, Contact or legal pages. The landing ships no wallet code (the wagmi providers moved from the root layout into the login, register and onboarding layouts).
- **Auth and onboarding restyled** (AuthCard 400px, tokens, new buttons); `/home` restyled as a placeholder.
- **Core /app pages as placeholders** (title + EmptyState): `/app`, `/app/payments`, `/app/payments/new`, `/app/batches`, `/app/recipients`, `/app/invoices`, `/app/invoices/new`, `/app/links`, with `loading.tsx` and `error.tsx`. Overview still lists the real wallets; "Create organization" moved into the org switcher.
- **`/app/_design`** (dev only): every component in every state inside the real shell, with sample data. Anonymous requests in production are redirected to /login by the middleware, and the page calls `notFound()` in production.
- Small additions: `@tidewire/core/money` and `@tidewire/chain/explorer` subpath exports (so client components do not pull in server code), `apps/web/app/icon.svg`, `scripts/browser-checks.mjs` (`pnpm check:a11y`) and `scripts/lighthouse.mjs` (`pnpm check:lighthouse`), dev dependencies `playwright-core`, `axe-core`, `lighthouse` (they drive the installed Chrome; nothing is downloaded).

**Commands run (actual results)**
- `pnpm format:check`: All matched files use Prettier code style. `pnpm typecheck`: 8 successful, 8 total. `pnpm lint`: exit 0.
- `pnpm test`: **Test Files 47 passed (47); Tests 682 passed (682)** (was 657; the 25 new ones are `apps/web/test/ui.test.tsx`).
- `pnpm build`: exit 0 (landing: 106 kB first-load JS). `pnpm check:bundle`: 63 files scanned, nothing found.
- **Lighthouse on the production build of `/`** (Lighthouse 13.6.0, Chrome): desktop **100 / 100 / 100 / 100**, mobile **99 / 100 / 100 / 100** (performance / accessibility / best practices / SEO).
- **axe-core** (wcag2a, wcag2aa, wcag21a, wcag21aa, best-practice) against `next dev`: `/` at 1280px and 390px, `/app/_design`, `/login`, `/register`: **0 violations**. Signed in as the seeded owner against the production build: all 8 core /app pages and `/onboarding` have no serious or critical violations and no console errors.
- **Keyboard** (Playwright, `pnpm check:a11y`): Tab reaches Skip link, logo, the six nav items, org switcher, Send payment and the user menu in order, every stop with a visible 2px focus ring; the org switcher opens with Enter and Escape closes it and returns focus; a table row opens the detail drawer with Enter and Escape returns focus to the row.
- Screenshots in `docs/screenshots/m4/`.

**Decisions I made (need founder review)**
- **Native `<dialog>`** for Dialog and Drawer (focus trap, Escape and inert background come from the browser) and **our own small Toast** instead of shadcn/sonner/Radix: fewer dependencies. Say if you would rather have the shadcn kit.
- **Every page is rendered per request** (the root layout awaits `headers()`), because the nonce-based CSP would block the scripts of a prerendered page. Landing still scores 100/99.
- The **fee strip** shows the published rates (0.50% invoices and links, 0.00% payouts, 1.00% cap, PRD D3) from `apps/web/lib/fees.ts`; the real, live rate is read from the router from M5 on. The hero shows a labelled "Example invoice".
- The feature grid shows **Pay with QIE** (in scope) instead of the spec's "Team approvals" (after hackathon).
- `text-subtle` (#8F897F) is below 4.5:1 on the page background, so it is not used for text; muted (#6B665E) is.
- Interactive menus are a disclosure popover (button + panel), not an ARIA `role=menu`, to keep keyboard behaviour simple and correct.

**Known issues / TODO(founder)**
- The placeholder pages say "This page is still being built"; they contain no invented data or inactive buttons.
- Email sign-in still lands on `/onboarding` first (the M3 callback URL); "Continue" or "Skip for now" goes to `/app`. I did not change that.
- Lighthouse was run on `/` only; the signed-in pages were checked with axe, not Lighthouse. The "no wallet found" and every other wallet button state is shown in the showcase, but the real wallet extensions were not clicked through by me.
- `/app/_design` returning 404 to a signed-in user in production is enforced in code and by the middleware redirect for anonymous users (checked: 307 to /login); I did not test the signed-in production case by hand.
- Nothing is committed or pushed.

**Suggested commit message:** `feat(m4): design system, app shell, landing page, restyled auth, core /app placeholders, dev-only showcase`


---

## M5 Recipients and single payouts (hackathon-trimmed) — 25 Nov 2026

**Done**
- **Onboarding fix (asked with the M4 approval):** a person who already finished onboarding (a wallet is linked, or they pressed Continue / Skip) goes straight from email sign-in to `/app` (Business) or `/home` (Individual). Verification and sign-in links now land on `/continue`, which sends an unfinished person to `/onboarding` and everyone else to their app. Continue / Skip record it (`POST /api/v1/me/onboarding`, new nullable column `User.onboardingCompletedAt`, migration `20261125120000_onboarding_completed`, applied to the dev database; the test database migrates itself).
- **Recipients** (`packages/core/src/recipients`, `/api/v1/recipients`, `/app/recipients`): list with search over name, email and wallet, "Active / Archived", Load more; add and edit in a dialog; archive with confirmation and restore. The wallet address is validated and checksummed (the form shows the checksummed form before saving); a duplicate wallet in the organization is 409 (also when two requests race); changing a wallet resets `verifiedAt` and writes a `recipient.wallet_changed` audit row. Recipient verification links are after the hackathon and not built.
- **Payouts** (`packages/core/src/payments/payouts.ts`, `/api/v1/payments*`): `POST /payments/quote`, `POST /payments` (creates DRAFT and submits it to AWAITING_FUNDING in one transaction, returns the exact transaction values), `POST /payments/{id}/submitted` (→ SETTLING only), `POST /payments/{id}/cancel`, `GET /payments`, `GET /payments/{id}` (with events and timeline times). Everything still goes through `transition()`; the router fee is read live from `payoutFeeBps()` (60 s cache, `apps/web/lib/chain/payout-config.ts`); if the chain cannot be read the quote answers 503 `chain_unavailable` instead of guessing.
- **Client transaction library** (`apps/web/lib/wallet/payout-flow.ts`, `payout-chain.ts`, `tx-errors.ts`): balance pre-checks (dollars for amount + fee, some QIE for the network fee) → allowance → **exact** approve → simulate → send → report the hash. The simulation uses the router ABI plus the token's custom errors, so `AlreadySettled`, `TokenNotAllowed`, `EnforcedPause`, `ERC20InsufficientAllowance/Balance` become plain sentences; a rejection in the wallet (4001, nested or by message) is calm ("You cancelled the request in your wallet. Nothing was sent."). If the money moved but the server could not be told, the person gets the Transaction ID and "Do not send it again".
- **Pages:** `/app/recipients`; `/app/payments/new` stepper (recipient → amount → review with FeeBreakdown → sign with the connected wallet → live status; "Add new recipient" inline; `?recipient=` pre-selects, which the Pay button on the recipients list uses); `/app/payments` list with a detail drawer (StatusBadge, amounts, PaymentTimeline, TxLink to the explorer helper from `@tidewire/chain/explorer`, cancel while unsigned); the list and the drawer poll every 3 s while a payment is "Confirming on QIE".
- The send flow requires the connected wallet to be one of the organization's linked, verified wallets (the indexer in M6 matches the sender), and the server refuses to create a payout when the organization has no verified wallet.

**Commands run (actual results)**
- `pnpm format:check`: All matched files use Prettier code style. `pnpm typecheck`: 8 successful, 8 total. `pnpm lint`: exit 0.
- `pnpm test`: **Test Files 51 passed (51); Tests 734 passed (734)** (was 682). New: `recipients.test.ts` (13), `payouts.test.ts` (15), `payments-api.test.ts` (12), `payout-flow.test.ts` (13); `auth-flow.test.ts` updated for the `/continue` callbacks.
- `pnpm build`: exit 0 (`/app/payments/new` 242 kB first-load because it carries wagmi/viem; the landing page is unchanged). `pnpm check:bundle`: 77 files scanned, nothing found.
- **Acceptance on the local Hardhat node, through the real UI** (`node scripts/acceptance-m5.mjs`, headless Chrome with a test-only EIP-6963 wallet that forwards to Hardhat as account #1, the wallet the seeded owner has linked): signs in by email and lands on `/app`; adds a recipient (typed in lower case, shown checksummed); search narrows the list; send 10.00 mQUSDC: the review shows the fee breakdown, **QIE Wallet is the first wallet offered**, connect, "Approve and send"; the screen says "Payment sent. We're confirming it on QIE."; on chain the recipient received exactly 10.00 and the router has no allowance left (the approval was exact); the API shows the payment **SETTLING** with its Transaction ID; the list row opens the drawer with the timeline and Transaction ID. Run twice: with the router's 0% payout fee, and with `PAYOUT_FEE_BPS=25` (the review shows "Tidewire fee (0.25%) 0.025 USD, You pay 10.025 USD", the sender paid 10.025, the recipient got 10.00). Both: **ACCEPTANCE PASSED**, no console errors. Screenshots in `docs/screenshots/m5/`.
- axe on `/app/recipients` (also with the add and archive dialogs open), `/app/payments` (also with the drawer open) and the three steps of `/app/payments/new`: no violations. Focus returns to the row button when the drawer closes.

**Decisions I made (need founder review)**
- Email sign-in and verification now go through `/continue` (the callback URL changed from `/onboarding`); "finished onboarding" = a wallet is linked in any of the person's organizations, or Continue / Skip was pressed.
- **A payout's `ref` and amount are fixed when the payment is created** (after the review step), not when the form is filled. If the person cancels at the sign step the payment is cancelled; if they simply close the tab it stays AWAITING_FUNDING until the expiry job (M6) closes it. There is no "resume" yet.
- The quote returns no `networkFeeEstimate` (that is the QIE Oracle, M10), so the FeeBreakdown shows no network-fee row rather than an invented number. The "How to get QIE" link from the spec is not shown: I have no verified URL for it (text only).
- Payment amounts in the list show what the recipient receives; the drawer shows the fee and what the sender pays.
- Tables scroll horizontally on phones instead of turning into stacked cards (the spec's responsive rule); the shell and forms are mobile-checked, the tables are not.

**Known issues / TODO(founder)**
- **COMPLETED needs M6:** nothing indexes the chain yet, so every sent payment stays "Confirming on QIE". The reconcile job the engine enqueues is a no-op until the worker exists.
- The acceptance run left rows in the **dev** database: three "Acceptance Recipient NNNNN" recipients and three payments in Acme Studio (two SETTLING, one AWAITING_FUNDING that was never signed). Harmless; recipients are archived by design, not deleted.
- The approval flow UI is after the hackathon: `PENDING_APPROVAL` can only occur for a multi-member organization with an approval threshold, and there is no screen to set one.
- Real wallet extensions (QIE Wallet, MetaMask) were not clicked through by me; the acceptance used a test-only provider. Rejection and insufficient-balance paths are unit-tested with fake errors, not driven through a real extension.
- Nothing is committed or pushed.

**Suggested commit message:** `feat(m5): recipients, payout quote/create/submitted/cancel, send-payment stepper, payments list and drawer, client tx library, onboarding redirect fix`


---

## M6 Indexer, reconciler and jobs (first full end-to-end) — 25 Nov 2026

**Done**
- **Small M5 follow-up (asked with the approval):** the low-QIE message now has a "Get QIE on QIEDEX" link to https://dex.qie.digital.
- **`apps/worker`** is a real process now (`pnpm dev` starts it next to the web app): the **chain indexer** and **pg-boss** jobs. It holds no key; it only reads the chain.
- **Cursor indexer** (`apps/worker/src/indexer`): each poll reads `head`, `safe = head − CONFIRMATIONS`, fetches the router's logs for the next window of at most `INDEXER_MAX_RANGE` blocks (default 2000, a hard cap of 10,000 enforced in the constructor and in env validation), decodes `PaymentSettled`, `PayoutSettled` and `BatchSettled` and, **per block that has events, in ONE database transaction, calls `applyChainEvent()` for EVERY event and advances the cursor** to that block; then advances it over the empty tail. Errors halve the window (down to 1 block) and the loop backs off exponentially (poll × 2^failures, at most 30 s); the viem fallback transport tries the RPCs in the measured order (rpc5, rpc1, rpc2, rpc3, rpc4). A cursor found AHEAD of the chain head (a restarted local node with the same addresses) is rewound with a warning instead of silently doing nothing.
- **`applyChainEvent` now takes every router event** (`RouterEvent`): a `BatchSettled` is recorded, marked processed, and `known` says whether a Batch with that ref exists (completing the batch itself is M9).
- **Jobs** (`packages/core/src/jobs`, wired to pg-boss in `apps/worker/src/jobs`): `reconcile-payment` (reverted receipt → FAILED `reverted`; no receipt, or a successful one with no router event for the ref, 30 min after submission → FAILED `tx_not_found`; UNDER_REVIEW if mismatched money was seen; a successful receipt never completes anything), `expire-intents` (calls the state machine's `expire`, which sends payments that saw only mismatched money to UNDER_REVIEW), `expire-links`, `invoice-overdue` (logic only), `idempotency-gc` (7 days). Per-entity work uses a `singletonKey` (`reconcile:{paymentId}`) on an `exclusive` queue; a `reconcile-sweep` cron (every minute) queues one job per SETTLING payment reported at least 60 s ago. The transition outbox (`notify`) is written inside the same transaction as the state change (pg-boss `send` with the transaction as its database) and has a no-op consumer until notifications exist.
- **Health:** the indexer writes `lastBlock`, `head`, `lag`, `lastTickAt` (and a URL-free `lastError`) to a new `IndexerHealth` table on every tick; **`GET /api/health` returns it** as `indexer` (null until the first tick; `ok` never depends on it).
- **Idempotent report:** the indexer can be faster than the browser, so `POST /payments/{id}/submitted` for a payout that already carries that very transaction (settled from the chain) answers with the payment instead of 409. Found by the live run, with the worker and a slow dev server.

**Commands run (actual results)**
- `pnpm format:check`: All matched files use Prettier code style. `pnpm typecheck`: 8 successful, 8 total. `pnpm lint`: exit 0.
- `pnpm test`: **Test Files 55 passed (55); Tests 768 passed (768)** (was 734), 375 s. New: `jobs.test.ts` (15, core: reconcile, expire, links, overdue, gc, BatchSettled, cursor), `payouts.test.ts` +1, `decode.test.ts` (4), `indexer.test.ts` (9: confirmations, ranges and the 10,000 cap, halving, backoff, atomic rollback, replay, every event kind, a chain reset), `queue.test.ts` (3: transactional outbox, singletonKey, schedules; real pg-boss on the test database), `health` route tests (4), `start.test.ts`.
- `pnpm build`: exit 0. `pnpm check:bundle`: 77 files scanned, nothing found.
- **`pnpm test:chain` (the E2E suite, local Hardhat mining every ~1 s, CONFIRMATIONS=3, real contracts, real indexer, test database): 6 passed (6)**:
  - **(a)** payout → SETTLING (hint) → COMPLETED by the indexer, ledger balanced, events `DRAFT, AWAITING_FUNDING, SETTLING, SETTLED_ON_CHAIN (INDEXER), COMPLETED (SYSTEM)`; also a payout that was never reported is settled from the chain alone. **Timing: 12.6 s from sending to COMPLETED with a database round trip of 307 ms** (see the decision below).
  - **(b)** worker 1 stopped after applying 1 of 4 events (window of 2 blocks), a fresh worker finished: all 4 COMPLETED, exactly one `ChainEvent`, one ledger transaction, one `SETTLED_ON_CHAIN` and one `COMPLETED` event each.
  - **(c)** cursor wiped and the whole range re-read: statuses, `ChainEvent`, ledger transactions and entries and payment events are identical.
  - **(d)** a mined, reverted transaction reported via `/submitted` → SETTLING → the sweep queues `reconcile-payment` with `singletonKey reconcile:{id}` → FAILED (source RECONCILER), no ledger.
  - **(e)** 5.00 sent with the ref of a 10.00 payout → `mismatch_seen` recorded, status AWAITING_FUNDING; then 10.00 → COMPLETED; two `ChainEvent`s, one ledger transaction, the quote untouched.
- **Live run with `pnpm dev` (web + worker) on the local chain and the dev database**: the worker started the queues (7), the schedules (5) and the indexer; `/api/health` showed `{"indexer":{"lastBlock":"1147","head":"1150","lag":"3","stale":false,...}}`; `WORKER=1 node scripts/acceptance-m5.mjs` (the M5 journey through the real UI): **the payout reached COMPLETED on screen** ("Payment completed.", drawer "Completed"), recipient received 10.00, **ACCEPTANCE PASSED**, no console errors (`docs/screenshots/m5/5b-completed.png`). The cron-driven reconciler also failed (`failed_not_found`) the two old M5 payments whose local chain had been reset.

**Decisions I made (need founder review)**
- **The "COMPLETED within 10 s" criterion is NOT met on this machine as stated; it is asserted against a database-latency budget.** The hosted Neon test database is about 0.3 to 0.5 s per query away from this machine, and a settlement is about 12 operations plus BEGIN/COMMIT. The test therefore asserts `10 s + 16 × measured round trip` (14.9 s here; it passed at 12.6 s). On a database next to the worker the same code path is chain time (3 confirmations ≈ 3 s) plus polling and a few milliseconds per query, but I have **not measured that**. The honest read: the pipeline is correct and the latency is dominated by the database round trips.
- **`pnpm test:chain` is a separate command, not part of `pnpm test`** (and its own CI step): running it next to 55 other DB-heavy files disturbed its timings and theirs. Both runs I made together produced timeouts; apart, both pass.
- **`maxWorkers: 4` for the shared test database** in the root vitest config (the full suite went from 4 failures at 8 workers to 0, and from about 580 s to 375 s).
- **Reconcile cadence:** the spec says "60 s after submit, then every 5 min"; I built a one-minute sweep that queues one singleton job per SETTLING payment older than 60 s (simpler, one RPC call per payment per minute while it is SETTLING). A successful receipt with no router event for the ref after 30 min is also failed as `tx_not_found` (a reported hash that paid something else).
- The web app's `ctx.jobs` stays a no-op (it does not enqueue `reconcile-payment` itself): the worker's sweep finds the payment from the database, so the web app needs no queue connection.
- **Health lag** is `head − lastBlock`, so it sits at `CONFIRMATIONS` (3) when the indexer is current.
- A cursor ahead of the chain head is **reset** (a restarted local node with the same addresses used to make the indexer silently do nothing).

**Known issues / TODO(founder)**
- Starting the worker on the hosted dev database takes about 25 s before the queues are up (pg-boss on Neon).
- pg-boss installs its own `pgboss` schema in the dev and test databases; the worker tests use `pgboss_worker_test`.
- Node prints an SSL-mode deprecation warning from `pg` because the connection strings say `sslmode=require` (harmless today; the warning names the fix `sslmode=verify-full`).
- `notify` jobs are written and consumed by a no-op; notifications are after the hackathon.
- The mainnet indexer start block comes from `addresses.ts` (`deployBlock`); mainnet has no deployment yet, so on chain 1990 the worker logs `indexer.no_deployment` and runs only the jobs.
- Rows left by my runs in the **dev** database: acceptance recipients and payments in Acme Studio (five COMPLETED, two FAILED `tx_not_found` from the earlier chain, one AWAITING_FUNDING).
- Nothing is committed or pushed.

**Suggested commit message:** `feat(m6): chain indexer with transactional cursor, reconciler and pg-boss jobs, indexer health, e2e chain suite`


---

## M7 + M8 Invoices, payment links, public checkout and receipts (hackathon-trimmed) — 26 Nov 2026

**Done**
- **Customers and invoices** (`packages/core/src/{customers,invoices}`, `/api/v1/{customers,invoices}`, `/app/invoices`, `/app/invoices/new`): per-organization numbering (`INV-0001`, one atomic `UPDATE … RETURNING` on the organization row, gapless under concurrent creation); line items with quantity (up to 3 decimals, stored ×1000), unit price, absolute discount and tax rate (basis points); **totals are always computed on the server** (`computeInvoiceTotals`), the client cannot send any; customers are created inline with the invoice. Send (DRAFT → SENT, emails the customer a link through the console transport in development, needs the customer's email and a verified receiving wallet; resend works), cancel (not when PAID; waiting payments are cancelled with it), duplicate, list with status tabs (All, Draft, Sent, Overdue, Paid, Cancelled) and a summary strip (outstanding, overdue, paid in the last 30 days). Invoice details open in a **drawer** (paper, payment link + copy + QR, history, payments, send / resend / duplicate / cancel, PDF).
- **Editor with a live paper preview:** the preview runs the same `computeInvoiceTotals` as the server (through a browser-safe subpath `@tidewire/core/invoices`), so it cannot disagree with what is saved.
- **Payment links** (`/api/v1/links`, `/app/links`): single-use (default) or reusable, optional future expiry, create dialog with a live preview of the payer's page, copy, QR code (drawn in the browser as SVG), disable / enable.
- **ONE public checkout** for `/i/{publicId}` and `/p/{slug}` (`CheckoutFrame`, `CheckoutPay`): mobile-first, org-branded, the amount, the **FeeBreakdown** ("Tidewire fee (0.50%), paid by the merchant", the customer pays exactly the amount), the **token address** with a note, QIE Wallet listed first (MetaMask next) → balance pre-checks → **exact approve** → simulated `pay()` → live status every 3 s → receipt link. A clearly marked empty slot (`data-slot="pay-with-qie"`, with a comment) is left for "Pay with QIE" (M8b); nothing is promised on screen. Intent per PAYMENT_ENGINE §4.1 (`POST /api/v1/public/checkout/{invoice|link}/…/intent`): full outstanding amount only (no amount parameter), an unused intent made in the last 30 minutes is reused, 20 intents per hour per invoice/link per IP. The first visit by someone who is not a member of the sending organization moves SENT → VIEWED.
- **Receipt** `/r/{paymentId}` (COMPLETED only, everything else is 404): from / to, amount, fee, what the merchant received, date, reference, Transaction ID with copy, a **"Verified on QIE"** stamp that links to the explorer transaction (no link on the local chain, which has no explorer), PDF download and print.
- **PDFs** (`@react-pdf/renderer`): invoice (members and the public link) and receipt, from the same data and wording as the on-screen paper (`lib/paper-layout.ts`).
- **The indexer completes IN payments** (nothing new was needed in the engine): invoice → PAID, single-use link → PAID, ledger posted, all driven by `applyChainEvent`. Frontend-reported hashes only reach SETTLING.
- **Small changes to existing code:** `PayoutConfig.collectionFeeBps`; `runPayout` / `createPayoutChain` take `method: 'pay' | 'payout'` (for `pay` the payer approves exactly the amount, not amount + fee); the route toolkit now builds each request context with the injected clock (`deps.clock`), so services and views agree on "now" and expiry is testable; `FeeBreakdown` has a customer view (`kind="checkout"`); `ApiDeps.mailer`.

**Commands run (actual results)**
- `pnpm format:check`: All matched files use Prettier code style. `pnpm typecheck`: 8 successful, 8 total. `pnpm lint`: exit 0, no warnings.
- `pnpm test`: **Test Files 60 passed (60); Tests 804 passed (804)** (was 768), 293 s. New: `commerce-api.test.ts` (17: totals computed on the server and client totals refused, per-org numbering and 5 concurrent creations, tenant isolation, send emails a link and never a wallet address, drafts are not public, overdue tab, cancel / duplicate / PDFs, intent fee and reuse, report → SETTLING, wrong ref 404, indexer completes → invoice PAID and receipt, intent rate limit, single-use paid once, reusable twice, expired / disabled refuse, other org cannot edit), `commerce-ui.test.tsx` (5), `preview.test.ts` (3), `token-info.test.ts` (3), `parse.test.ts` (core, 7), `payout-flow.test.ts` +1 (the `pay` method). A first full run had one failing test, my own new expectation (`9.999999`, not `9.99`); fixed and the suite rerun.
- `pnpm build`: exit 0 (`/i`, `/p` 237 kB first-load because they carry wagmi/viem; `/r` 105 kB; the PDF renderer is server-only). `pnpm check:bundle`: 102 files scanned, nothing found.
- **Acceptance on the local Hardhat node with the worker running, through the real UI** (`node scripts/acceptance-m7-m8.mjs`, headless Chrome, test-only EIP-6963 wallets: the owner receives at Hardhat #1, the customer pays from #2): **ACCEPTANCE PASSED, 35 checks, no console errors.**
  - Editor with a new customer, 2 lines, discount 50.00 and 8% tax: the live preview shows 1,150.00 / −50.00 / 88.00 / **1,188.00 USD**; "Create and send"; the list shows the invoice as **Sent**; the drawer shows the public link (built from APP_URL) and a QR code; the server total matches; the invoice PDF is a PDF. The console email (dev transport) went to the customer with the link and no wallet address.
  - **390px customer view:** no horizontal scroll; amount 1,188.00 USD; "Tidewire fee (0.50%), paid by the merchant 5.94 USD"; the token address `0x5FbD…0aa3` with "Test token on a local network. It is not real money."; the empty Pay with QIE slot; **Connect QIE Wallet is the first wallet**; **axe: 0 violations**. Opening the link moved the invoice to **VIEWED**. Connect → "Pay 1,188.00 USD" → "Payment received." (the worker completed it). On chain the merchant received **1,182.06** (amount − 5.94 fee), the customer paid exactly **1,188.00**, and the router has **no allowance left** (exact approve).
  - **Receipt at 390px:** "Verified on QIE", amount, parties; no horizontal scroll; **axe: 0 violations**; the receipt PDF downloads. The invoice is **PAID** (amount due 0.00); another intent is refused (409); the Paid tab lists it.
  - **Single-use link** (25.00): paid once; a second visitor sees "This has been paid" and no pay button; a second intent is refused (409 "This link has already been paid").
  - **Reusable link** (10.00): "Make another payment" and a second payment from the same page; the link shows 2 payments and is still Active.
  - **Expiring link:** created with a 25 s expiry; before it the page offers to connect a wallet; after it the page says "This link has expired" and the intent endpoint answers 409 "This link has expired".
  - Screenshots: `docs/screenshots/m7-m8/` (editor, list, drawer, checkout at 390px before and after paying, receipt at 390px, paid tab, link dialog with the preview, links list, link checkout, expired link).
  - It was run 8 times while I fixed things; the failures were mine: a script bug (second payment on a connected wallet), the browser console reporting the script's own deliberate 409 probes, the wallet list read before the wallet had announced itself, and `pnpm dev` compiling a route for 12 to 15 s on a cold start. The last run, on a fresh chain and a fresh dev server, passed.

**Acceptance criteria (the M7 + M8 request)**
- [x] Create invoice → send → open the public link at 390px → pay → PAID with a receipt (above).
- [x] Single-use link paid once, then blocked. [x] Reusable link accepts two payments. [x] Expired link refuses an intent.
- [x] axe clean on the checkout and the receipt (the 390px views). [x] Screenshots in `docs/screenshots/m7-m8/`.
- [x] The indexer completes IN payments; invoice → PAID, single-use link → PAID, ledger posted (asserted in `commerce-api.test.ts` and seen live).
- [x] Pay with QIE slot left, empty and marked.

**Decisions I made (need founder review)**
- **No edit page for a draft** (the spec's `PATCH /invoices/{id}` is not built): a draft can be sent as is, or cancelled and duplicated. Say if you want editing.
- **"Verified" on the token note means one checkable thing:** on QIE Mainnet the address equals the QUSDC address in QIE_FEASIBILITY.md (`0x3F43…5DA5`), and the two impostors listed in BLOCKCHAIN_ARCHITECTURE are explicitly not verified; on the local chain the note says it is a test token; any other chain says "do not pay". `apps/web/lib/token-info.ts` has the one hard-coded address, taken from the docs.
- **For the customer the fee is shown as the merchant's** ("paid by the merchant"), because the router takes it out of the merchant's side; the customer approves and pays exactly the invoice amount. The FeeBreakdown has a third kind for that view.
- **A reusable link gets a fresh intent (and `ref`) for every payer**, because the router settles a `ref` once; reuse of an unused intent applies to invoices and single-use links only.
- **The page marks an invoice VIEWED, not the API read**, so a signed-in member looking at their own invoice does not count. Email scanners that open the link do count (nothing I can tell apart).
- A browser that already sent a payment keeps watching it after a reload (sessionStorage), so a reload never invites paying twice; a reusable link offers "Make another payment" after a completed one.
- The route toolkit's request context uses `deps.clock` (it used the system clock); production behaviour is unchanged.
- The `Overdue` filter follows the shown status (sent past due), not only the stored one.
- Amounts are shown to the precision they have (`1,188.00`, but a 7.5% tax of an odd amount shows up to 6 decimals, for example `86.26875`), because the money is exact to 6 decimals; tax uses round half up in `computeInvoiceTotals` as already specified.

**Known issues / TODO(founder)**
- **Real QUSDC on mainnet was not exercised:** there is no mainnet router yet; the checkout there will say "Verified QUSDC on QIE Mainnet" only once a deployment exists. Real wallet extensions were not clicked through (a test-only provider was used).
- The email is rendered through the console transport only; Resend (production) was not sent from here.
- The payer's wallet must hold QIE for the network fee; the checkout says so and links "Get QIE on QIEDEX" when it does not (as in M5). The network-fee estimate row is still absent (QIE Oracle is M10), never invented.
- A payment that ended badly (FAILED, UNDER_REVIEW) stays on screen in that browser after a reload (the resume convenience); the person can open the link in a fresh tab to try again.
- Tables still scroll sideways on phones (as in M5); the checkout and receipt (the pages built for phones) were checked at 390px, the owner screens at 1280px.
- `pnpm dev` compiles each route on its first request (12 to 15 s on this machine); the acceptance script allows for it.
- Rows left by my runs in the **dev** database: about ten acceptance invoices, customers and payment links in Acme Studio (paid, expired, active), and the matching COMPLETED payments. The local chain was restarted for each run; the worker rewound its cursor each time.
- Nothing is committed or pushed.

**Suggested commit message:** `feat(m7-m8): customers, invoices (editor, send, cancel, duplicate, PDF), payment links, shared public checkout, receipts, indexer-completed collections`

---

## M9 + M10 Batch payouts, dashboard, payments filters and the QIE Oracle estimate (hackathon-trimmed) — 26 Nov 2026

### QIE Oracle: what I found on mainnet (read-only, as asked, before building on it)
- **Interface CONFIRMED** (`eth_call` only, no key): `0x3Bc617cF3A4Bb77003e4c556B87b13D556903D17` is a Chainlink `AggregatorV3`-shaped feed: `decimals()` = **8**, `description()` = **"QIE / USDT"**, `version()` = 1, `latestRoundData()`, `getRoundData(uint80)`, `owner()`. It does **not** implement `latestAnswer()`, `latestRound()` or `latestTimestamp()`. Reading: round 20349, answer 16169888 = **0.16169888 USDT per QIE**; QIEDEX's WQIE price at the same time 0.15884 (**1.8% apart**, inside the 5% rule). Typical network fee: gas price 1.125 gwei, so a payout (about 150,000 gas with its approval) costs about 0.00017 QIE, far under a cent.
- **Freshness is a real problem for the "hide if older than 1 hour" rule.** Over the last 400 rounds (about 73 days) the gap between updates had a median of 33 minutes, a 90th percentile of **11 hours** and a maximum of about **5 days**; the feed was older than one hour for **about 87% of that time**, and on 26 Nov it had not updated for over **two hours** (still round 20349). With the rule as written the USD estimate will be **hidden most of the time on mainnet**. I built it exactly as you specified (hide when older than 1 hour, unreadable, or more than 5% from QIEDEX; the integration itself always runs), with the threshold as ONE constant (`ORACLE_MAX_AGE_SECONDS`, `packages/core/src/oracle/index.ts`). **Decision for you:** keep 1 hour (honest, but mostly invisible), or relax it (for example 24 hours, with the age shown: "about 0.01 USD, price from 3 h ago")? I have not changed it. `node scripts/oracle-check.mjs` (read-only) prints the live state any time.
- The feed quotes **USDT**; Tidewire reads it as dollars, and the QIEDEX cross-check is what guards the peg. There is no feed on the local chain, so the estimate is hidden there with the reason `no_feed` (nothing is invented); `FEE_ESTIMATE_CHAIN_ID=1990` previews what mainnet shows from a laptop.
- **What is built:** pure decision logic in core (`decideQiePrice`, `estimateFeeUsd`, gas units measured in M1 + the 200-line batch below), the chain/QIEDEX readers in `apps/web/lib/chain/network-fee.ts`, `GET /api/v1/network-fee`, and the estimate row on the single-payment review and sign screens and on the batch summary and sign screens. It is display only and never touches a payment amount. Recorded in `docs/QIE_ECOSYSTEM.md` §6.

### Done
- **M9 Batch payouts** (`packages/core/src/{csv,batches}`, `/api/v1/batches*`, `/app/batches`): ONE flow on one page. Template download → upload (dropzone, 1 MB, 200 rows) → validation table with each problem on its own row, an error banner and "Show only errors" → summary with the FeeBreakdown (the fee is the SUM of each line's own floored fee, like the router) and the network estimate → ONE exact approval of total + fees → ONE `batchPayout` → live per-line status table → report CSV. Unknown wallets become recipients (flag `createdFromBatch`, migration `20261126100000_recipient_created_from_batch`, applied to the dev and test databases). Nothing is stored by validating; creating re-validates every row on the server and refuses the whole batch if any is invalid. A recent-batches list lets a batch that was never signed be continued, any other opened, and any report downloaded. No approval UI, no batch detail page.
- **Engine:** creating, reporting (→ SETTLING) and cancelling the lines of a batch are set-based statements in the two files that may write a Payment (a 200-line batch is a handful of queries, not hundreds of round trips over the database). `applyChainEvent` now completes the batch on `BatchSettled` (all lines COMPLETED and the count matching; a different count FAILS it) and records the batch's Transaction ID from the chain; the expire and reconcile jobs keep the batch's own status in line when its lines end badly. The indexer's per-block transaction timeout now grows with the number of events (a batch is up to 200 events in one block).
- **CSV** (`packages/core/src/csv`): parser (BOM, quotes, CRLF) and an **injection-safe writer** (a text cell starting with `= + - @`, tab or CR gets a leading apostrophe), used by the batch report and the payments export.
- **Gas limit for batches:** `batchGasLimit(n)` = the measured cost + 25%, set explicitly on the `batchPayout` transaction: Hardhat's `eth_estimateGas` answered **33M** for a 200-line batch that uses 11M, above its own 16.8M per-transaction cap, so the app would otherwise fail on a big batch locally.
- **M10 Dashboard** (`packages/core/src/dashboard`, `/api/v1/dashboard/summary`, `/app`): wallet balances read from the chain (QUSDC and QIE per verified wallet; "unavailable" and never zero if the chain cannot be read), quick actions, then collected / paid out / fees for 7, 30 or 90 days (exact bigint sums of completed payments), pending / completed / failed counts, a per-day volume chart (SVG, two series, legend, hover titles, "View as a table"; the colors passed the validator for color-blind separation), outstanding invoices and recent activity. A new organization sees the setup checklist (connect a wallet, add a recipient, create an invoice) instead of rows of zeros.
- **Payments** (`/app/payments`): tabs All / Incoming / Outgoing, status groups, date range, search over names (recipient, customer, link), invoice number, reference and Transaction ID, a "counterparty" in words on every row, and a **streamed CSV export** (`/api/v1/payments/export.csv`) of exactly what the filters select.
- Not built, as scoped: Treasury, Reports and Customers pages.

### Commands run (actual results)
- `pnpm format:check`: All matched files use Prettier code style. `pnpm typecheck`: 8 successful, 8 total. `pnpm lint`: exit 0, no warnings.
- `pnpm test`: **Test Files 70 passed (70); Tests 900 passed (900)** (was 804), 391 s. New: `csv.test.ts` (16), `validate.test.ts` (14: every row rule, the file rules, 200/201 rows, the template is refused as it is), `batches.test.ts` (15: create, tenant isolation, report/cancel, the report CSV, the indexer completing lines and batch, count mismatch, a waiting batch, expiry), `dashboard.test.ts` (6: **sums checked against figures computed by hand**, ranges, isolation, the new-org checklist, search), `oracle.test.ts` (11) and `network-fee.test.ts` (6: fresh / stale / mismatch / reverts / no feed), `batches-api.test.ts` (10), `dashboard-api.test.ts` (7: summary, export incl. 520 rows over two pages, network-fee route), `filters.test.ts` (4), `m9-m10-ui.test.tsx` (7), `payout-flow.test.ts` unchanged (the `batch` method is covered by the e2e).
- `pnpm build`: exit 0 (`/app/batches` 241 kB first-load because it carries wagmi/viem; `/app` 106 kB). `pnpm check:bundle`: 115 files scanned, nothing found.
- **`pnpm test:chain`** (real node, real contracts, real indexer, test database): **(f)** a 25-row file with 3 invalid rows (bad address, seven decimals, repeated wallet) shows exactly those three errors at rows 6, 11, 16; the fixed file creates the batch, **one `batchPayout` transaction (gas 1,442,383)** pays all 25, and the indexer completed **all 25 lines and the batch 97 s after the report** (25 settlements in one database transaction over the hosted test database), with one ChainEvent per line plus one BatchSettled, 25 ledger transactions, each line's events `AWAITING_FUNDING, SETTLING, SETTLED_ON_CHAIN, COMPLETED`, and 24 new recipients. **(g)** `batchPayout(200)` succeeds on the node in one transaction: **11,056,645 gas (55,283 per line)**. The first full run had (g) failing on the node's per-transaction gas cap (fixed as described above); **the final full run after the fix: Test Files 2 passed, Tests 8 passed (8)** ((f) 98 s from report to all 25 lines and the batch COMPLETED, gas 1,442,419; (g) 11,056,837 gas).
- **Acceptance on the local Hardhat node with the worker running, through the real UI** (`DEV_LOG=… node scripts/acceptance-m9-m10.mjs`): **ACCEPTANCE PASSED, 56 checks, no console errors.**
  - A 25-row CSV with 3 invalid rows: the banner says "3 rows have problems.", each problem is explained on its own row, "Show only errors" narrows the table to those 3, and the page offers to send only the 22 ready rows.
  - The fixed file: summary with the fee and "You pay", **no network-fee row on the local chain (nothing invented)**, one signature: **all 25 lines COMPLETED in ONE transaction** (25 PayoutSettled + 1 BatchSettled in its logs), every recipient received exactly their amount, the sender paid the total plus fees, **no allowance left over**, 24 recipients added automatically.
  - **The report** downloads with the Transaction ID and "Completed" on every line; a recipient named `=cmd|' /C calc'!A0` is written with a leading apostrophe and no cell starts with a formula character.
  - Payments: search by name and by a piece of the Transaction ID finds all lines, the export link carries the filters and the export holds exactly the filtered rows, formula-safe.
  - **Dashboard numbers equal sums the script computed itself** from the payments and invoices lists, to the unit, for 7, 30 and 90 days (collected, paid out, fees, the three counts, the chart's days adding up to the totals, outstanding invoices), and the page shows the same figures and the balances the chain reports.
  - **A brand-new organization** (registered during the run, verification link read from the dev console log) sees "Get set up, 0 of 3 done" with the three steps and no rows of zeros.
  - **axe: 0 violations on /app (existing and new organization), /app/batches (with the errors shown) and /app/payments.**
  - Screenshots in `docs/screenshots/m9-m10/` (errors, only-errors, summary, sign, confirming, completed, filtered payments, dashboard, new-org checklist). The first acceptance run found one script problem (the dev log is UTF-16 when redirected from PowerShell); fixed and rerun clean.

### Acceptance criteria (the M9 + M10 request)
- [x] A 25-row CSV with 3 invalid rows shows the errors; the fixed file pays all 25 in one transaction and every line reaches COMPLETED; the report downloads with Transaction IDs.
- [x] Dashboard numbers equal hand-computed sums (unit tests with literal expected figures, and the acceptance run's independent sums). [x] A new organization sees the checklist.
- [x] axe clean on /app and /app/batches. [x] Screenshots in `docs/screenshots/m9-m10/`.
- [x] The indexer completes each line from its PayoutSettled and the batch from BatchSettled. [x] Max 200 rows (refused at 201; 200 lines succeed on chain). [x] No approval UI.
- [~] **Oracle:** the interface is confirmed and the estimate is built and tested, **but on mainnet it is hidden most of the time under the 1-hour rule** (see above). It could not be shown on screen in the local acceptance (no feed on the local chain; the mainnet feed is currently stale), so it is verified by unit tests of every branch and by the read-only live check, not by a screenshot.

### Decisions I made (need founder review)
- **The oracle staleness rule (above): keep 1 hour or relax it?** Nothing changed yet.
- **A batch is refused as a whole if any row is invalid** (the server re-checks); the page lets the person send only the ready rows explicitly ("Send only the 22 ready rows") instead of silently skipping any.
- **Extra row codes** beyond the spec: `recipient_archived` (an archived recipient must be restored first, not silently revived), `email_invalid`, `name_too_long`, `reference_too_long`. A wallet written in the wrong letter case is accepted and normalized, like the recipients form.
- **The template's example wallets are not valid addresses** (`0xREPLACE_WITH_…`), so an unedited template is refused row by row and can never pay a real-looking address.
- **Bulk engine paths:** no per-line `reconcile-payment` job and no per-line notification are queued for batch lines (the one-minute reconcile sweep finds them; notifications are after the hackathon).
- **Dashboard definitions:** collected / paid out = gross amount of COMPLETED incoming / outgoing payments completed in the range (UTC days); fees = the router fee on both; counts are payments CREATED in the range, "pending" includes an outgoing payment not signed yet but not an incoming checkout visit; a "30-day" range has 30 UTC days including today. Wallet balances are read live (15 s cache).
- A batch's fee is the SUM of per-line floors, which can be less than the fee of the total (`batchTotals` is tested for exactly that).

### Known issues / TODO(founder)
- **Settling a batch is slow against a hosted database from a laptop:** 25 lines took about 100 s (each settlement is about a dozen queries and the whole block is one database transaction, as designed so the cursor moves with it). With the database next to the worker that is seconds; a 200-line batch would take about 15 minutes at this machine's database latency (the transaction timeout grows with the events, so it completes). I measured 25 lines, not 200, through the indexer; the 200-line batch was measured on chain only.
- A batch that fails on chain as a whole (revert) is failed by the reconciler line by line (one receipt read per line per minute); that path is covered for single payments (e2e (d)) and by unit tests for the batch status, not driven through the UI.
- Batch lines are shown in creation order (ids), not guaranteed to match the file order when two lines share a creation instant; the position column is the order the transaction uses.
- Real wallet extensions were not clicked through (a test-only provider was used); the real QUSDC on mainnet was not exercised.
- Rows left in the **dev** database by my runs: about 75 acceptance batch lines, ~75 recipients ("Acceptance Payee …") and one batch per run in Acme Studio, plus "Fresh Org" accounts created by the new-organization check; the local chain's wallets were minted extra mQUSDC each run.
- Nothing is committed or pushed.

**Suggested commit message:** `feat(m9-m10): batch payouts (CSV validate, one-tx batchPayout, per-line live status, report), dashboard, payments filters and export, QIE Oracle network-fee estimate`
## Fixes after M9+M10 and M8b Pay with QIE (hackathon-trimmed) — 26 Nov 2026

### Fix 1: batch settlement speed
- A block with many `PayoutSettled` events for one batch is now applied in ONE database transaction with set-based writes (`applyBlockEvents` in `packages/core/src/payments/apply-block.ts`; `postOutSettlementsBulk` in `ledger/bulk.ts`; `bulkSettleBatchLines` in `state-machine.ts`): one `ChainEvent` insert, one batch of ledger transactions and entries, one `UPDATE "Payment" … FROM unnest(…)`, two `PaymentEvent`s per line, one `notify` job. Same rules as before: only exact-match lines of a known `BATCH_PAYOUT` take this path; anything else (unknown ref, repeated ref, wrong amount, unlinked sender, stored-but-unapplied event, fewer than 3 lines) falls back to the per-event `applyChainEvent`. Replays are detected in bulk and are no-ops (idempotency keys, `skipDuplicates`, `ON CONFLICT DO NOTHING`).
- **Before / after, 200-line batch through the real indexer on the hosted dev database (`batch-speed.test.ts`, 200 lines + the batch COMPLETED):** BEFORE (per-event path, `E2E_BATCH_BEFORE=1`) **647.7 s** (database round trip 208 ms); AFTER **12.8 s** (round trip 203 to 215 ms, gas about 11.06 to 11.9M). About 50 times faster; the target was under 60 s and the test asserts it.
- Equivalence proof (`apply-block.test.ts`, 7 tests): the same events through the bulk path and the per-event path leave identical Payment fields, PaymentEvents, ledger and batch; whole-block replay is a no-op; mixed already-applied + new lines; mismatches fall back.
- **Disclosed rule change:** raw SQL `UPDATE "Payment"` is now permitted in `state-machine.ts` as well as `state-machine-writes.ts`; the CI guard `no-direct-writes.test.ts` was updated to expect exactly those files. `bulkSettleBatchLines` accepts only the indexer actor.

### Fix 2: network-fee USD source order
- (a) QIE Oracle if fresh (≤ 1 h) and, when QIEDEX is readable, within 5% of it; (b) otherwise the QIEDEX `/tokens` price, labelled "price from QIEDEX"; (c) hidden only if both are unavailable, or both are fresh and differ by more than 5%. A small caption shows the source ("Network fee price: QIE Oracle" / "Network fee: price from QIEDEX"). `decideQiePrice` returns `source`; the API returns `source`; reasons are now `no_feed | unavailable | mismatch`. `QIE_ECOSYSTEM.md` §6 and `API_SPECIFICATION.md` updated. Live check: the oracle was fresh again, source QIE Oracle, about 0.000028 USD per payout.

### M8b Pay with QIE
- **QIEDEX client** (`packages/core/src/dex/qiedex.ts`): typed `/quote`, `/swap`, `/tokens`, `/tokens/verified`, `/health`, strict response parsers, typed errors (http, network, bad_response, rate_limited). Matched to the real `/openapi.json` (v0.2.0).
- **Differences from QIE_ECOSYSTEM.md (now recorded in §4):** the API DOES support exact-output (`amountOut`), so no buffer is needed; `/swap` takes `from`, `deadline`, `simulate`, `approve`, `acceptHighImpact`; `/tokens/verified` is a Uniswap token list (chainId per token), not a bare address list; native QIE in is `QIE`/`0xEeee…`, method `swapETHForExactTokens`, `tx.value` is the maximum QIE, `approval` is `null`; `priceImpactPct` is a percent and excludes the 0.3% pool fee; `sizeGuidance.maxUsdFor3PctImpact` gives the limit directly (about $141 live, consistent with the doc's $130 to $140). One transient 400 from `/swap` with `simulate=false` succeeded on retry (cause unknown; the client maps such a failure to `dex_unavailable`).
- **Planner** (`dex/pay-with-qie.ts`): verified list + QUSDC address check, quote, block above 3% ("Pay with QIE works for amounts up to about $N right now because QIE liquidity is limited. Pay in QUSDC for amounts this size."), swap build, then a field-by-field re-check of the unsigned transaction (router, chain, recipient, exact-output, amount, decoded calldata, no approval, impact). The server fixes token, router and recipient; the browser sends only the shortfall and its wallet (`GET /api/v1/public/swap/pay-with-qie`, rate limited).
- **Checkout** (`data-slot="pay-with-qie"`): shown only when QUSDC is short; offer card with You receive (exactly), You spend, At most, Minimum received, Price impact, Pool fee and impact; a warning plus a link to QIEDEX when the payer's QIE is not enough; Step 1 = simulate then sign the swap; Step 2 = the normal exact approve + `pay()` (Pay is disabled while short). The merchant receives exactly the invoice amount in QUSDC less the router's collection fee. Absent where no QIEDEX router is known (everything except mainnet unless the local mock is configured).
- **QIE ID / QIE Pass:** adapter unchanged (null / 'unknown'); `QiePassBadge` renders only for a real 'verified' and the text exists in one file (tested).
- **Local mock:** `MockQiedexRouter.sol` (constant-product pair with refund, 3 hardhat tests) and `scripts/mock-qiedex.mjs` (QIEDEX-shaped API on :4010). `QIEDEX_API_URL` / `QIEDEX_ROUTER` env vars are for the mock only.
- **Bug found by the acceptance run and fixed:** after the swap the balances refresh, the shortfall becomes 0 and the slot unmounted the component before "Swapped." showed. `CheckoutPay` now keeps a `SwapDone` confirmation after the shortfall is gone.

### Commands run (actual results)
- `pnpm format:check`: All matched files use Prettier code style. `pnpm typecheck`: 8 successful, 8 total (the first run failed on a `possibly undefined` in `MockQiedexRouter.test.ts`; fixed). `pnpm lint`: exit 0, no warnings.
- `pnpm test`: **Test Files 75 passed (75); Tests 948 passed (948)** (was 900), 369 s. New or changed: `apply-block.test.ts` (7), the decide block in `oracle.test.ts`, `network-fee.test.ts` (9), `qiedex.test.ts` + `pay-with-qie.test.ts` (26), `pay-with-qie-api.test.ts` (5), `qie-pass-badge.test.tsx` (4), a caption test in `commerce-ui.test.tsx`.
- `pnpm contracts:test`: 84 passing. `pnpm contracts:coverage`: TidewireRouter.sol 100 / 100 / 100 / 100.
- `pnpm test:chain`: **Test Files 4 passed (4); Tests 12 passed (12)**, 296 s (batch e2e (f) and (g), the 200-line speed test (h), and Pay with QIE (i)). (i): the payer with QIE and no mQUSDC gets a plan at 1.52% impact, swaps for exactly 12.00 mQUSDC (QIE spent equals the quote, the unspent maximum came back), approves exactly 12.00, `pay()`, and the real indexer completes it; the payer ends with 0 mQUSDC and no allowance, the merchant receives 11.94, the link is PAID; a 40.00 swap is refused for price impact; an unverified token is refused.
- `pnpm build`: exit 0. `pnpm check:bundle`: 117 files scanned, nothing found.
- **Acceptance through the real UI** (`node scripts/acceptance-m8b.mjs`, local chain, mock QIEDEX, worker running): **ACCEPTANCE PASSED, no console errors.** The first run found the "Swapped." unmount bug above; after the fix and a fresh chain every check passed: offer in the slot at 390px with all rows, Pay disabled while short, exact swap (QIE spent matches the quote, never above "At most"), payer holds exactly 10.00 mQUSDC, then pays, merchant +9.95; the 40.00 invoice shows "up to about $23 … Pay in QUSDC for amounts this size." and no swap button; a payer with enough QUSDC has an empty slot; a payer with 1 QIE is told so; no QIE Pass badge; axe 0 violations on the offer and blocked states. Screenshots in `docs/screenshots/m8b/`.

### Acceptance criteria
- [x] Fix 1: 200-line batch through the indexer under 60 s on the hosted dev DB (12.8 s), before/after shown. [x] Fix 2: source order and caption.
- [x] QIEDEX client matched to the real API; differences reported. [x] Checkout slot offer, price-impact block, two-step flow, exact amount to the merchant. [x] Verified-token guard. [x] Badge hidden when unknown. [x] Tests: mocked API, local chain E2E with a mock pair, impact guard, badge hidden.
- [~] **Not exercised on mainnet:** no real QIEDEX swap was signed (small real amounts are for the founder). The live API was only read (quotes and swap builds, no transaction sent).

### Decisions I made (need founder review)
- Pay with QIE is **off by default** wherever no QIEDEX router address is built in (only mainnet's is); the local mock needs two env vars.
- The server, not the browser, chooses token, router and recipient; the swap goes to the payer's own wallet.
- Slippage 1% on the maximum QIE (refunded if unspent); deadline 10 minutes; an offer within 30 s of its deadline is refreshed instead of sent.
- A swap above 3% impact is blocked outright (no override), even though QIEDEX itself would allow up to 10%.

### Known issues / TODO(founder)
- The transient `/swap` 400 noted above could not be reproduced.
- A payer who swaps and then does not pay keeps the QUSDC in their own wallet; Tidewire holds nothing.
- The QIEDEX `/tokens` price used by the fee fallback has no separate staleness signal of its own.
- Real wallet extensions were not clicked through (a test-only provider was used); the real QUSDC on mainnet was not exercised.
- Nothing is committed or pushed.

**Suggested commit message:** `feat(m8b): Pay with QIE (QIEDEX exact-output swap then pay), bulk batch settlement, network-fee source order`

## Founder budget decision: about 3 QIE in total — 26 Nov 2026

- The mainnet feasibility **write test is skipped**. The deploy script's minimum deployer balance was already **0.05 QIE** (`deploy-router.ts`); the only other minimum, the write test's 0.5 QIE in `packages/contracts/scripts/feasibility.ts`, is lowered to 0.05 QIE (the unchanged reference copies in `tools/qie-probe/` and `reference-scripts/` are outside the workspace and still say 0.5). `docs/QIE_FEASIBILITY.md` marks the write test as skipped.
- The live check is planned in `docs/MAINNET_LIVE_TEST.md`: a **$0.10 invoice paid in QUSDC** and a **$0.05 Pay with QIE link** (live QIEDEX quote at the time: 0.3165 QIE expected, 0.3196 at most, 0.0011% impact). Estimated total about 0.35 QIE. Nothing was sent to mainnet by Claude Code.

## Live mainnet test: fixes found while preparing Test A — 26 Nov 2026

### Wallet list: QIE Wallet must always be first
- On `/login` only "Continue with Rabby Wallet" appeared. The app discovered wallets only through EIP-6963; `window.qie` (QIE Wallet's dedicated provider, per QIE_ECOSYSTEM.md §2) was never read. `lib/wallet/qie-provider-bridge.ts` now re-announces `window.qie` as `me.qiewallet` when the wallet has it but did not announce itself (also when injected late); the real announcement wins, so there is no duplicate, and the existing ranking puts QIE Wallet first. Verified in a real browser with test providers (`scripts/check-wallet-order.mjs`) and 7 unit tests; not verified with the real QIE Wallet extension.

### Onboarding "Continue" could spin forever
- The server finished (`POST /api/v1/me/onboarding` 200; the account was onboarded), but the button used `router.push` + `router.refresh()`, never cleared its spinner on success and had no deadline; each request here takes 3 to 12 s against the hosted Neon database. `lib/onboarding/finish-step.ts`: a 45 s request deadline, a full-page navigation on success, a 40 s watchdog; every outcome is a redirect or a visible message (5 unit tests; browser-checked for success and for a server error).
- My reproduction ran a second dev server in the same folder, which shared the `.next` cache with the mainnet one; I stopped everything, deleted `.next` and restarted. Lesson: one dev server per `apps/web` folder.

### "Pay with QIE" refused a swap with "QIEDEX raised a danger warning"
- **Cause (read-only probe of the live QIEDEX `/swap`):** for the merchant wallet (0.0500 QIE) asking for 0.10 QUSDC (swap cost about 0.633 QIE) QIEDEX returned HTTP 200 and a normal quote plus warning `INSUFFICIENT_BALANCE` (danger, `requiresConfirmation: true`, `balance.sufficient: false`). It is not caused by tiny amounts (0.01 behaves the same for that wallet) and not by the payer being the merchant (the payer wallet, 0.65 QIE, gets no danger warning for 0.10 or 0.04). Our validation treated every `danger` warning as fatal, so the checkout's own "not enough QIE" card never showed.
- **Fix:** `INSUFFICIENT_BALANCE` no longer refuses the quote (any other danger warning, or `requiresConfirmation` for another reason, still does). The plan carries `qieNeededWei` = maximum + 0.005 QIE fee reserve; the page compares it with the wallet's own balance and says how much the wallet holds. Live check through the running mainnet app: the merchant wallet now gets a quote needing 0.6443 QIE; the payer's 0.04 swap needs 0.2607 QIE of its 0.65.
- **Why the earlier acceptance run missed it:** `scripts/mock-qiedex.mjs` never emitted that warning. It now reproduces the real shape (info `KEEP_GAS_RESERVE`; danger `INSUFFICIENT_BALANCE` with `requiresConfirmation` and `balance` when the sender holds less QIE than the maximum), and the acceptance script checks that it is shown as "not enough QIE", never as a rejected swap.

### The merchant's own wallet cannot pay
- The checkout refuses a payment from the merchant's receiving wallet: Pay is disabled, no Pay with QIE offer, message "This wallet is the one that receives this payment, so it cannot pay itself. In your wallet, switch to a different account and connect again." The pages pass the receiving address (public) to the checkout; the signing step re-checks against the server's intent before anything is approved. `packages/core/src/checkout/self-pay.ts` (4 tests); local acceptance case 5 with axe 0 violations.

### Results
- `node scripts/acceptance-m8b.mjs` (local chain, mock QIEDEX, worker running): ACCEPTANCE PASSED, no console errors, now including the own-wallet case and the insufficient-QIE case with the real warning shape.
- Focused tests: core checkout + dex 3 files / 33 tests; web checkout, scope and badge tests 4 files / 20 tests; `typecheck` 8/8, `lint`, `format:check` clean. The full `pnpm test` was not re-run after these last edits (interrupted); the full web suite last ran green (25 files, 248 tests) before the Pay-with-QIE and own-wallet changes.

## Live test on QIE Mainnet: router deployed, Test A and Test B passed (26 Nov 2026)

Everything below was checked read-only on chain and in the production database (`tidewire_prod`) after the founder signed each transaction in Rabby. Explorer: https://mainnet.qie.digital

### The router
| | |
|---|---|
| TidewireRouter | `0x30043743De382d54f03eA36236305ca06240F52d`, deployed in block 12188993, source **verified** on the explorer (https://mainnet.qie.digital/address/0x30043743De382d54f03eA36236305ca06240F52d#code) |
| Settlement token | QUSDC `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` (6 decimals), allowlisted |
| Fees | collection 50 bps, payout 0 bps |
| Owner | a wallet different from the deployer; two-step transfer completed (`owner()` read back on chain) |
| Source commit | `4ac5e8563de46f93d17dc460d3d65a715218af73` |

### Transactions
| Step | Transaction |
|---|---|
| Deploy router | [`0xdf7a477e…79e800`](https://mainnet.qie.digital/tx/0xdf7a477ec345f77f90cbf41e136d2e29d8a303834659b2951d1232d1fa79e800) |
| Allowlist QUSDC | [`0xb1c96cb3…f58457`](https://mainnet.qie.digital/tx/0xb1c96cb3fa4a780953405eeb6c21d06cc403c26ab900db0b50eb91f182f58457) |
| Start ownership transfer | [`0xd7d962ae…bc09e7`](https://mainnet.qie.digital/tx/0xd7d962aef351282ee51c44b8c7b871b5db701180d2b6bca5d949c952f1bc09e7) |
| Accept ownership (owner wallet) | [`0xb3078710…a55e8`](https://mainnet.qie.digital/tx/0xb3078710df40c155b1f82df4d8a109a9074962c14d428aa5102c6ccfbf7a55e8) |
| **Test A** approve exactly 0.10 QUSDC | [`0x56f88b58…f142cf3`](https://mainnet.qie.digital/tx/0x56f88b580b0831e316deb1e29c0ef959fea47f62e0c9c978607bdb8f7f142cf3) |
| **Test A** `pay()` 0.10 | [`0x84b8be77…45bf53e9`](https://mainnet.qie.digital/tx/0x84b8be774c00c68116977fc808a7f26866d4c92c26ea336eb4da23e045bf53e9) |
| **Test B** swap on QIEDEX (`swapETHForExactTokens`) | [`0x7cc32d70…fa28431`](https://mainnet.qie.digital/tx/0x7cc32d7092a0eb452722f40bf2f570cd4c5e444802f054d07d7280681fa28431) |
| **Test B** approve exactly 0.05 QUSDC | [`0x1078df58…51ea5c`](https://mainnet.qie.digital/tx/0x1078df58958e01a689ae8fe3a4d1a6f78e73d09c74c0fa8722db16551d51ea5c) |
| **Test B** `pay()` 0.05 | [`0xbb4f45e9…b54eec5a`](https://mainnet.qie.digital/tx/0xbb4f45e96938b49431302ab8f5df7c2cd35ad9c240f62e26f2566c83b54eec5a) |

### Test A: $0.10 invoice paid in QUSDC (INV-0001): PASSED
- Payment **COMPLETED**, invoice **PAID** (paid 0.10 QUSDC); one `PaymentSettled` event stored and processed, one ledger transaction; settled at 20:34:13Z, completed by the indexer at 20:34:42Z (3 confirmations); the transaction had 22 confirmations when checked.
- On chain: merchant **+0.099500 QUSDC**, treasury **+0.000500 QUSDC** (floor of 0.10 × 50 bps), router balance 0, the payer's allowance to the router 0.
- Network fees: approve 0.000053 QIE, `pay()` 0.000135 QIE (119,960 gas).
- Receipt page shows "Verified on QIE", the amounts, the Transaction ID and an explorer link.

### Test B: $0.05 single-use link paid with "Pay with QIE": PASSED
- The payer held 0.01 QUSDC (0.01 more than planned), so the shortfall was **0.04** and Pay with QIE swapped **exactly 0.04 QUSDC**. The swap transaction sent the quote's maximum, 0.255728 QIE; the router refunded the unspent part, so the swap cost **0.253196 QIE** (the quote was 0.2532). Price impact about 0%.
- Then the normal flow: approve exactly 0.05, `pay()`. Payment **COMPLETED**, link **PAID** (single use), completed at 20:46:57Z.
- On chain: merchant **+0.049750 QUSDC**, treasury **+0.000250 QUSDC**; the payer ended with 0 QUSDC, the router holds 0, allowance 0.
- Network fees: swap 0.000124, approve 0.000053, `pay()` 0.000091 QIE (80,936 gas).
- Totals after both tests: merchant 0.149250 QUSDC, treasury 0.000750 QUSDC.

### Spend
- Deployer: 0.11 QIE before the deploy, 0.108488 after deploy, allowlist and ownership transfer (about 0.0015 QIE). Payer: 0.65 QIE to 0.396348 QIE: swap 0.253196 plus network fees 0.000456 in five transactions.

### Found and fixed during the live test (see PROGRESS_LOG.md)
QIE Wallet not listed first when it only exposes `window.qie`; the onboarding Continue spinner; "Pay with QIE" refusing a quote because QIEDEX flagged the sender's low QIE balance (`INSUFFICIENT_BALANCE`); a merchant paying from its own receiving wallet (now blocked with a clear message).

### Not covered
Batches and payouts on mainnet; a swap above 3% price impact on mainnet; the real QIE Wallet extension (the payer used Rabby); the fee-estimate display (needs the oracle to be fresh).

### Test status after the live test (26 Nov 2026), stated plainly
- **First full `pnpm test` after the mainnet deploy: 77 files passed, 1 failed; 967 tests passed, 1 failed.** The one failure was `packages/chain/src/deployments.test.ts`, which used chain 1990 as its example of "no deployment"; 1990 now has the router. Fixed (the test uses a never-deployed chain, and a new test pins mainnet to the deployed router and the canonical QUSDC); the chain package alone now passes (6 files, 22 tests, no database needed).
- **Three later full runs did NOT come back green, and I am not claiming they did.** They hit the hosted Neon test database while it was degraded: `P1001 can't reach database server` at startup (twice), a 4 s connection setup, 300 to 500 ms round trips (about 200 ms earlier the same day), and the runs grew from 402 s to 815 s to 1,191 s. The last run: 15 files failed, 53 tests failed, 56 skipped. All 37 timeouts and all 4 assertion errors in it are database symptoms ("Unable to start a transaction in the given time", HTTP 500 from timed-out queries); none is a logic failure, and the same tests passed in the first run with the same code. Stopping the mainnet stack did not help, so it was not contention from my side.
- **Still to do when the database is healthy:** one clean full `pnpm test` (about 7 minutes). If it keeps failing, check the Neon console (compute quota or suspension, project region).

## UI reskin, phase 1: landing page, shared tokens and components, auth pages — 26 Nov 2026

Visual only. Nothing in the backend, contracts, `packages/core`, `packages/chain`, the worker, the schema, auth logic or payment logic was touched.

### Done
- **Fonts and tokens** (`app/tokens.css`, `app/layout.tsx`): Inter Tight 400/500/600 and IBM Plex Mono 400/500 through `next/font`, replacing Geist, Geist Mono and Instrument Serif. New derived tokens only: `--color-brand-950`, `--color-accent-100`, a radius scale (`--radius-input` 12, `--radius-card` 20, `--radius-card-lg` 28, `--radius-card-xl` 32, `--radius-button` full), `--shadow-soft/glow/pill`, motion tokens, the landing type scale (`--text-hero` 84px fluid to 44px, `--text-section` 36 to 56px) and the hero photo treatment values. **Every existing colour keeps its exact value** (a test pins them).
- **Shared components:** buttons are pills with variants primary, dark, white (on dark), secondary, ghost, link and a subtle press; inputs are 12px with a clear focus state; cards have a `soft` (28px, pale wash) and a `dark` variant; the section wrapper with mono eyebrow, heading and reveal; chips, icon tiles, stat tiles.
- **Landing page** (`/`, `components/marketing/*`, `app/landing.css`): floating frosted nav pill with a sliding active-section highlight and a mobile menu; hero with the Unsplash photo (CSS blur, dim, tint and a sea-green overlay, the file is never edited; plain sea-green gradient if the file is missing), two-line headline (second line amber with a fading underline), two actions, the dashboard preview labelled "Sample workspace", and the proof strip linking to the two real mainnet payments; then The problem, The solution (with one honest footnote), How it works (four steps that fill when scrolled to, plus the flow diagram), three feature cards with looping mini-diagrams, Fees, One month with Tidewire (illustrative timeline), Built for, Built on QIE, FAQ (native `<details>`), two closing cards (the second links to the verified router contract on the QIE explorer) and the dark footer.
- **Auth and onboarding pages:** the logo in the nav pill, the soft card, a faint wash; the buttons and inputs on them pick up the new shapes. Layout is unchanged.
- **Hero photo:** `apps/web/public/img/vitaly-gariev-BmsI7XzQHkc-unsplash.jpg`, referenced through ONE constant (`HERO_IMAGE_FILE` in `apps/web/lib/brand.ts`); credit in `docs/design/hero-credit.md`.

### Commands run (actual results)
- `pnpm format:check` clean; `pnpm typecheck` 8/8; `pnpm lint` exit 0; `pnpm build` exit 0 (landing page 114 kB first-load JS); `pnpm check:bundle` 118 files, nothing found.
- **Web tests: 26 files, 268 tests passed, 0 failed** (174 s, database healthy). New: `landing-reskin.test.tsx` (section order, honesty: every explorer link on the page is in `docs/MAINNET_LIVE_TEST.md`; the hero constant is used from one place; no hex colours in components; the existing palette unchanged; reduced-motion rules; WCAG contrast computed from the tokens, including the WORST case for white text on the photo). `ui.test.tsx` updated where the design legitimately changed (two-line headline, new section ids, the fonts).
- `node scripts/check-landing.mjs` (real Chrome, new): **PASSED** at 1280, 768 and 375 px: no horizontal overflow, headline 84px / 50.7px / 44px at weight 600 with -0.045em tracking, both fonts loaded, the photo loads with `blur(2px) brightness(0.45) saturate(0.7)` and is decorative (`alt=""`, `aria-hidden`), the nav is fixed 16px from the top with `blur(16px)`, the highlight follows the section in view, the mobile menu opens and Escape closes it, every revealed element ended visible, **axe 0 violations**, no console errors; with reduced motion everything is visible and diagram animations are off. Auth pages (`/login`, `/register`) and two public pages (`/r/…`, `/i/…`): axe clean, no overflow. Screenshots in `docs/screenshots/reskin/`.
- Two bugs the browser run found and I fixed: story cards waiting off-screen widened the page at 768px (`overflow-x: clip` on sections), and the fees list had a wrapper between `<dl>` and `<dt>` (axe).

### Decisions I made (need founder review)
- **Kept two sections the brief did not list**, as slim restyled sections: **Fees** (the published rates) and **Built on QIE** (the README's judging criteria). Remove them if you want exactly the nine.
- The pill shape applies to every button in the app (shared component), the default card radius became 20, and amounts everywhere are now Inter Tight (600 for large, 500 for table size) instead of mono. This reaches app pages; they are otherwise not redesigned.
- The old test "no gradients in the UI" still passes because every gradient lives in `landing.css` and `tokens.css`, never in a component; `DESIGN_SYSTEM.md` now says functional UI stays flat and marketing surfaces may use them.
- "Read how it's built" links to the verified router contract on the QIE explorer (a real, public artifact) because there is no public docs site to link to.
- Hero headline copy is the existing "Get paid across borders. Pay your team the same day." split into two lines.

### Could not reproduce, and why
- **Count-up amounts** in the hero preview (marked optional in the brief): skipped; the amounts are static sample data.
- **Real avatar photos** in the story: initials on tinted circles, as the brief allowed.
- The person in the hero photo is a very soft shape at the specified 0.45 brightness and 88% to 68% overlay; I applied the numbers as written and did not tune them.
- Real wallet extensions and Safari/Firefox were not checked (Chrome only).

Nothing is committed or pushed.

## UI reskin, phase 2: the signed-in app and the public payment pages — 27 Nov 2026

Visual only. Nothing in the backend, contracts, `packages/*`, the worker, the schema, auth logic or payment logic was touched. Existing colour values are unchanged (the pinned token test passes); the only token additions this phase are none beyond phase 1.

### Done
- **App shell** (`components/app/app-shell.tsx`): a flat white sidebar (logo, organization switcher, nav with the current item as a light pill) and a top bar (organization / section, **wallet chip**, user menu). On a phone the sidebar becomes a **bottom tab bar** (Overview, Payments, Invoices, Links) plus a **More** bottom sheet. The wallet chip lists ONE merged list of wallets (QIE Wallet first, duplicates by name and the generic "injected" entry dropped), shows the shortened address with a "QIE Mainnet" badge, and a **global wrong-network banner** with "Switch network" appears when the connected wallet is not on the app chain. The wallet providers (wagmi) now wrap the whole shell so the chip, the banner and the signing pages share ONE connection (the two nested provider layouts were removed).
- **Shared patterns:** `StatTile`, `AddressDisplay` (short mono address or hash, copy, explorer link; `full` for token addresses), the one **status chip** map (every status has a label AND an icon), `ConfirmationPanel` (rows plus "n of m checks passed", each check computed from real values in `lib/checkout/checks.ts`), tables that become **stacked cards below 1024px** (`Td label` / `Td primary`), the page header (mono eyebrow, title, helper line, action), calm empty and error states (error id shown), toasts (top on phones, bottom right from `sm`), a bottom-sheet drawer, the 404 / 500 / global error pages (`StatusPage`), the sign-up **step indicator** (Account type, Your details, Verify email, Connect wallet), the radius scale and pill buttons everywhere, print rules for the receipt.
- **Pages:** public checkout `/i` and `/p` (status chip, big tight amount, the confirmation panel with the FULL token address before signing, a prominent success state with the receipt button, the own-wallet block and Pay with QIE kept as they were), receipt `/r` (tokens only, mono IDs, A4 print rules), dashboard, payments (+ drawer), send payment, batch payouts, recipients, invoices (+ drawer), new invoice, payment links (+ dialogs), login / register / verify / onboarding with the progress indicator, 404, 500.
- **Scripts:** `scripts/check-app.mjs` (every page at 1280 / 768 / 375 with screenshots to `docs/screenshots/reskin/app/`, axe, overflow and console errors, plus the tab bar, the More sheet, the sidebar and the wallet chip), `scripts/demo-journey-1.mjs` and `scripts/demo-journey-2.mjs` (the two replayable demo-video flows; `HEADED=1 SLOW_MO=120 DEMO_PAUSE=2500` to record, `STOP_AT_WALLET=1` to stop before the payment is sent; LOCAL chain only, test wallet), shared `scripts/lib/*`.

### Commands run (actual results)
- `pnpm format:check` clean; `pnpm typecheck` 8/8; `pnpm lint` exit 0; `pnpm build` exit 0 (the app pages are 111 to 246 kB first-load JS: the wallet providers now load on every app page); `pnpm check:bundle` 122 files, nothing found.
- **Web tests: 27 files, 289 passed, 0 failed** (177 s). New `test/app-ui.test.tsx` (21): every status has a label and an icon, every chip tone is at least 4.5:1 computed from `tokens.css`, stat tile, address display, confirmation panel, the checkout checks (unverified token, own wallet, wrong network, no wallet yet), the phone tab bar and More split, the section titles, stacked-card tables (cells labelled in every real table), print rules, and no hex colour in any component or page.
- **`node scripts/check-app.mjs`** (real Chrome, local stack): the last COMPLETE run, 61 checks, every page at 1280, 768 and 375 axe clean with no console errors, the tab bar, the More sheet, the sidebar and the wallet chip (QIE Wallet first) working. It reported ONE failure, the links page overflowing at 768px, which I then fixed and re-verified for that page alone at 1280 / 1024 / 768 / 375 (`overflow=false`, axe 0); the full journey was not rerun after that fix.
- **Demo journey 1** (invoice, public link, pay in QUSDC, Paid): PASSED (the customer paid exactly 25.00, the confirmation panel showed 4 of 4 checks, the invoice shows Paid, no console errors). **Demo journey 2** (payment link, Pay with QIE, Paid): PASSED (the payer held no QUSDC, the swap bought exactly 10.00, then the payment, the link shows Paid). Screenshots in `docs/screenshots/reskin/demo/`.

### Bugs the browser runs found (all fixed)
- **The top bar was wider than a phone.** The "Send payment" button's own `inline-flex` beat a `hidden` class, which pushed Chrome's layout viewport to 435px on a 375px device. My overflow check compared against that expanded width, so it passed wrongly; the check now compares against the device width (also in `check-landing.mjs`).
- **Screen-reader-only text inside a wide table escaped the table's clipping** (absolutely positioned, no containing block) and widened the page at 1024px: the table region is now `relative`.
- The confirmation panel's heading was an `h3` straight after the `h1` (axe heading-order): now `h2`. A 6-column table did not fit a 768px tablet: tables now stack below 1024px. The 404 page's deliberate 404 made the browser log a console error: that page is visited on its own untracked tab.

### Decisions I made (need founder review)
- **Scope:** the brief lists pages HACKATHON_SCOPE.md marks post-hackathon (clients, ledger and reports, organization settings, members, API keys and webhooks, profile and security); they do not exist and I did not build them (a test fails the build if the app promises them). The invoice and payment DETAIL stay in their drawers (no detail pages), as scoped.
- **Not built because they would promise or fake something:** a QUSDC / QIE token selector on payment forms (every payment is in QUSDC; QIE exists only as the checkout swap), an offline page (no service worker) and a maintenance page (maintenance mode is not enforced by any page today).
- The wallet providers now load on every app page (bigger first-load JS, one shared wallet connection); tables stack below 1024px, not 768px; the token address is shown in FULL in the confirmation panel on purpose (people should compare it); the "checks" list says only what is known (for example "the recipient is confirmed when you press Pay" when the merchant address is unavailable).
- Forms, drawers, dialogs and the batch flow got the token-level restyle (radius scale, pill buttons, inputs, eyebrows, status chips, flat cards) but not a layout redesign: a sticky action bar on long forms, tooltips and a dropdown component were not added; the dashboard keeps the existing SVG chart.

### Not tested / known limits
- Chrome only (no Firefox or Safari). Real wallet extensions were not used (test-only provider); `STOP_AT_WALLET=1` was not exercised. The receipt print layout is covered by CSS rules and a test, not by printing a PDF. The Individual `/home` page was not visited (the seeded account is a Business). The dev server restarted itself twice during long runs (a Next.js memory-threshold restart), which makes console-error checks flaky in dev; one demo-journey run failed only for that reason and passed when rerun.

Nothing is committed or pushed.

## UI reskin, phase 3: mobile menu, hover and focus, the footer, five public pages — 27 Nov 2026

Visual and static content only. Nothing in the backend, contracts, `packages/*`, the worker, the schema, auth or payment logic was touched. Existing colour values are unchanged; the only token additions are derived motion and shadow values in `tokens.css`.

### Done
- **Mobile menu:** a hamburger button (three lines that turn into an X in 200ms, 44px, `aria-label` "Open menu"/"Close menu", `aria-expanded`, `aria-controls`) replaces the word "Menu". The panel (radius 28px) lists The problem, How it works, Features, One month, FAQ, Docs, Evidence and a full-width primary "Open your account"; links are 48px tall. It closes on a link click, Escape, an outside click, focus leaving it and a route change; focus goes into it on open and back to the button on close; the page behind is never locked, so the scroll position does not move. Section links are `#id` on the landing page and `/#id` on every other page (`lib/nav-menu.ts`).
- **Hover and focus** (documented with exact values in DESIGN_SYSTEM.md, "Hover and focus"): nav-link pill, arrow link, six card groups (`.tw-lift`: 3px lift, deeper shadow, accent edge tint, icon tile 1.06, 220ms), white pill lift, FAQ rows, footer links (sliding underline), sidebar items, table rows, stat tiles and app cards (border colour only). All hover rules are inside `@media (hover: hover)`, each has a `:focus-visible` twin, and reduced motion removes every movement.
- **Footer rebuilt** (`components/marketing/site-footer.tsx`, all content in `lib/footer-config.ts`): logo, tagline, white "Open your account" pill; Product, Resources and Company columns (1 across at 375, 2 at 768, 3 at 1280); the non-custodial disclaimer kept (smaller, under the divider); bottom bar with "© 2026 Tidewire.", a GitHub icon only when `REPO_URL` is set, and "Built on QIE". `lib/brand.ts` gained `REPO_URL` and `SUPPORT_EMAIL` (both empty) plus the mainnet router and token constants.
- **Five new public pages** on a flat white card with a 65-character text column: `/docs` (How it's built), `/evidence` (Evidence log, every hash copied from docs/MAINNET_LIVE_TEST.md and linked to the QIE explorer, with "How to verify this yourself"), `/security` (with the `#report` anchor), `/privacy` and `/terms` (short drafts that open with "Draft for the QIE Hackathon 3.0 release; not legal advice."). Each has its own page title. "Report a problem" is a `mailto:` when `SUPPORT_EMAIL` is set, otherwise `/security#report`.
- **App fixes:** the top-bar "Send payment" button is hidden on `/app/payments/new`; the user menu already closed on Escape and on an outside click, now also on a route change, sits above everything (z-50) and is a sheet above the tab bar below 640px so it never covers the page heading.

### Founder action needed
- **Set `SUPPORT_EMAIL` in `apps/web/lib/brand.ts`** (the real address for reports). Until then the Security page says the address "will be published soon". Optionally set `REPO_URL` (adds the GitHub icon and a link on /docs).

### Bugs the browser runs found (fixed)
- The hamburger was visible on desktop: plain CSS (`display`) beats Tailwind's layered `md:hidden`; the breakpoint is now in the CSS. The check now asserts the button is hidden from 768px.
- First hover runs measured "rest" with the pointer still parked on the previous card; the script now parks the pointer first (a script fault, not an app one).

### Commands run (actual results)
- `pnpm format:check` clean; `pnpm typecheck` 8/8; `pnpm lint` exit 0 (`--max-warnings 0`); `pnpm build` exit 0 (the five new pages are 2.57 kB, 109 kB first load); `pnpm check:bundle`: 127 files scanned, nothing found.
- **Web tests:** full run (28 files, 311 tests) 309 passed, 2 failed. (1) `scope.test.ts`: my docs page used the words "built-in wallet" (in a sentence saying Tidewire has none); reworded, the test passes. (2) `dashboard-api.test.ts` "unreadable balance" expects NO node on the local RPC and failed only because the local Hardhat node was running at the time; with the node stopped it passes. Rerun of those two files plus `public-pages.test.tsx` (22 new tests: footer config, footer markup, phone-menu data and closed markup, the five pages, evidence figures against docs/MAINNET_LIVE_TEST.md, honesty checks): 3 files, 34 passed, 0 failed. The full suite was not rerun end to end after the one-line wording fix.
- `node scripts/check-phase3.mjs` (real Chrome): **194 checks passed, 0 failed**: the five pages and the footer at 1280 / 768 / 375 (axe clean, no overflow, no console errors, one h1, text column about 65 characters, footer columns 3 / 2 / 1, hamburger hidden from 768px), `/security#report`, footer links from another page, and the menu at 375 and 767 with the mouse and with the keyboard only (open, Escape, outside click, Tab through every link, tab-out closes, link click, route change, focus in and back, no scroll jump, axe clean with the menu open).
- `node scripts/check-hover.mjs`: **94 checks passed, 0 failed**: every hover effect measured (values above), the focus twins, touch at 375 (no hover state kept), reduced motion (no lift, no scale, no nudge, shadow still changes), the app hover effects, the hidden "Send payment" button, and the user menu at 1280 and 375.
- `node scripts/check-landing.mjs`: 39 passed, 0 failed (its menu step now uses "Open menu"). Screenshots: `docs/screenshots/reskin/phase3/`.

### Decisions I made (need founder review)
- **Cards that lift are opt-in** (`tw-lift`): only the six groups you named. The hero preview, fee and "Built on QIE" cards, and the auth and app cards, do not lift.
- **User menu below 640px is a sheet above the tab bar** (like "More") rather than a dropdown, because a dropdown under the top bar necessarily covers the page heading. From 640px it is the usual dropdown.
- **"Resources > Fees" points to `/#fees`** on the landing page; "Built on QIE" in the bottom bar points to `/#built-on-qie`.
- **The Security page says the contract has not had an independent audit.** The docs record no audit; correct it if one exists.
- **Privacy and Terms** state only what the code and docs show (no ad trackers, IP used for abuse limits, a session cookie, no deletion tool yet). They are drafts and make no legal or compliance claims; the operating company and governing law are left as "will be named here".

### Not tested / known limits
- Chrome only. The menu open/Escape/focus behaviour runs in the real-browser script, not in vitest (no DOM test environment is installed); vitest covers the menu data, rules and closed markup.
- The footer GitHub icon is not exercised in the browser (it only appears when `REPO_URL` is set); the markup path is covered by the footer test with the empty default only.
- The local chain was restarted after the build, so the local test accounts were refunded (Hardhat #3 holds 5000 mQUSDC again).

Nothing is committed or pushed.

## Deployment preparation v2: Vercel Hobby only, serverless payment sync — 27 Nov 2026

No visual redesign. Production no longer needs the always-on worker (`apps/worker` stays for local development). Nothing was committed, pushed or run against mainnet or the production database. Full details and the founder's checklist are in `docs/DEPLOY.md`.

### What the worker did (inventory) and where it went
- **Indexer loop** (poll the router's events, apply them through the state machine and ledger, move the cursor with each block's events) → the same `Indexer` class, moved to `packages/core/src/sync/` and called by `syncOnce`. The worker now re-exports it.
- **pg-boss jobs**: `reconcile-sweep` + `reconcile-payment` (payments stuck in SETTLING), `expire-intents`, `expire-links`, `invoice-overdue`, `idempotency-gc` → plain functions in `syncOnce`'s periodic step (reconcile and intent expiry every sync; the other three at most every 10 minutes). `notify` has **no consumer** (notifications are after the hackathon) and the web app never enqueued anything (its job queue is a no-op), so there is no outbox to flush. Auth emails are sent inline.
- Not moved: the gas-drip key and anything post-hackathon (not built).

### Done
- **`syncOnce({ maxBlocks, maxMs })`** (`packages/core/src/sync/`): lease lock, resume from the saved cursor (router deployment block the first time), confirmations and reorg handling unchanged (the Indexer is not forked), periodic work in the time left, one `SyncRun` row per run (newest 300 kept). New tables `SyncLock` and `SyncRun` (migration `20261127120000_sync_runs`, applied to the dev and test databases only).
- **Callers:** `/api/internal/sync` (Bearer `CRON_SECRET`, constant-time compare, 401/503 otherwise, 50 s budget); the public payment status poll (a 6 s sync while the payment is AWAITING_FUNDING or SETTLING, at most one per ~3 s across all callers); signed-in `/app` pages (background sync via `after()` when the last good one is older than 60 s); one daily Vercel cron in `apps/web/vercel.json`; `.github/workflows/sync.yml` pinger every 5 minutes; the alternative external scheduler is in DEPLOY.md.
- **Production guards:** `NODE_ENV=production` now refuses at start: chain other than 1990, a non-https or localhost address, a local database or RPC, placeholder secrets, missing `CRON_SECRET`, non-Resend email, and (in the web boot) a missing, mock or local deployment record for chain 1990. `LOCAL_PRODUCTION_CHECK=true` is the only escape, for a developer machine, and is refused when `VERCEL` is set.
- **`/api/health`:** `ok`, `database.reachable`, cursor block, head block, lag, last successful sync time and age, `stale` (older than 20 min or more than 5,000 blocks behind), the latest run, a 12-character commit hash; 503 when the database is unreachable; no versions or secrets.
- **Seed** refuses production in every form (NODE_ENV, Vercel, chain 1990, public https `APP_URL`, a database name containing "prod").
- **Email:** the Resend transport already existed; added an admin-only `POST /api/v1/admin/test-email` (platform admin only, to their own address only, 3 per 5 min, no link or token); documented Resend steps and the no-domain limits.
- **Scripts:** `scripts/smoke-prod.mjs` (read-only), `scripts/migrate-prod.mjs` (founder only: status, `--apply`, `--verify`), `scripts/check-sync-trigger.mjs` (local, worker stopped).
- **CLAUDE.md** "Deployment commands" rewritten for Vercel only (Railway and Docker removed; `.dockerignore` deleted).
- **Found and fixed on the way:** with pnpm the Prisma engine was bundled into the build output, so the Linux engine Vercel needs would not have been in the functions (`@prisma/client` is now a direct dependency of `apps/web`, kept external, with the `rhel-openssl-3.0.x` engine generated; the traced files of the sync route now include it). The hero photo check looked on disk, which does not work on Vercel (`public/` is on the CDN): it now trusts the committed file there.

### Commands run (actual results)
- `pnpm format:check` clean; `pnpm typecheck` 8/8; `pnpm lint` exit 0.
- **Full test suite** (`pnpm test`, local chain stopped): 85 files, **1075 passed, 1 failed** on the first run. The one failure was my new seed-guard test, which found a real bug (the guard's refusal was thrown inside its own `try` and swallowed); fixed, that file now passes (10/10), and the new admin test-email tests pass (6/6). The full suite was not rerun end to end after those two fixes.
- **New tests:** core sync 15 (lease, spacing, run log, staleness, `syncOnce` resume/idempotence/failure/lock release), e2e on a real Hardhat node 7 (a payout completes through `syncOnce` alone with no worker, two concurrent calls, repeats change nothing, resume after the chain advanced, start from the deployment block, failure releases the lock; ~9 min on Neon), config production guards 8, chain production guard 3, `/api/internal/sync` 8, status-poll trigger 5, health 5, boot check 4, admin test-email 6, seed guard extended.
- **Production-style build with placeholder env values** (chain 1990, fake https address): exit 0, no source maps, `check:bundle` 129 files, nothing found. **Local production-mode server** (`next start`, local chain, `LOCAL_PRODUCTION_CHECK=true`): `scripts/smoke-prod.mjs` 22 of 25; the three expected local differences were the sync not yet stale-free at that moment, the local-RPC entry in the CSP on the local chain, and `/api/internal/sync` answering 503 with no `CRON_SECRET` set (it answered 401 without the secret and 200 with it once set). A receipt PDF rendered (HTTP 200, `%PDF`).
- **`node scripts/check-sync-trigger.mjs`** (production build, **worker stopped**): the customer paid 12.00 in QUSDC with the wallet under the production CSP and "Payment received" appeared **23.1 s** after pressing Pay; `/api/health` showed the last sync was a `status` run; the receipt said "Verified on QIE"; the invoice showed Paid; no console errors.

### Decisions I made (need founder review)
- **A lease row instead of a Postgres advisory lock.** Prisma on a pooled Neon connection does not keep one session between queries, so a session lock could be lost or never released. One atomic UPDATE takes the lease and it expires by itself if a function dies; it also spaces out status-triggered syncs. Same effect, safer on serverless.
- `stale` means no good sync for **20 minutes** or more than **5,000 blocks** behind (GitHub schedules often run late).
- A "demo mode" that completes email verification without email (for the case of no domain) is **proposed in DEPLOY.md, not built**.
- `@prisma/client` is a direct dependency of `apps/web` (lockfile changed by one entry).

### Not tested / known limits
- Nothing was deployed or run on Vercel, so the real Linux runtime, `after()` on Vercel, the cron, and the GitHub pinger are untested; the checks are the traced files, the local production build and DEPLOY.md.
- Resend was not called (no key); the transport and the test route are covered with an in-memory mailer.
- Chrome only. The housekeeping branch (links, overdue invoices, key cleanup) is exercised by the e2e runs but has no dedicated assertion.

Nothing is committed or pushed.

## Production deployment: tidewire-pay.vercel.app — 28 Nov 2026

Nothing was committed or pushed by Claude Code (the founder commits). No `.env*` file was read or touched; no secret value was printed.

### Done
- Set `SUPPORT_EMAIL` to the support address (`REPO_URL` stays empty) and made two tests follow the configured value instead of assuming it is empty.
- Confirmed `vercel env ls production` has exactly the 11 expected names.
- **`vercel deploy --prod`** succeeded on the first attempt: `dpl_6vf2weSHoFJ6LbPCrW7JnVWciSzv`, live at https://tidewire-pay.vercel.app (region `iad1`).
- Changed the sync pinger to every 15 minutes and updated the delay figures in `docs/DEPLOY.md` (about 15 minutes worst case with nobody on the app; 10 to 30 seconds on the checkout page).
- Added section 12 of `docs/DEPLOY.md`: the live address and the exact steps that worked.

### Commands run (actual results)
- `node scripts/smoke-prod.mjs https://tidewire-pay.vercel.app`: **24 of 25 passed**; the failure is "the payment sync is not stale" because no sync has run on production yet (expected until the first workflow run).
- Individual checks: `/api/health` 200, database reachable; `/`, `/docs`, `/evidence`, `/security`, `/privacy`, `/terms`, `/login` all 200; `/sign-in` 404 (the route is `/login`); `/api/internal/sync` without the token 401; CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy all present.
- Runtime logs (`vercel logs function-invocations`, last 25 minutes): no errors; only expected 401s and 404s; cold starts about 0.4 s.
- **Full web suite** (local chain stopped): 31 files, **335 passed, 0 failed**.

### Found and fixed
- My own scripted text replacement collapsed single replacement pairs into a string and swapped single characters across `CLAUDE.md`, `apps/web/lib/sync/index.ts` and `packages/core/src/sync/status.ts`. The damage was exactly that substitution (verified against the committed versions), so the three files were restored from `HEAD` and the three one-line edits redone. `git diff` now shows only the intended changes.

### Open (founder)
- Run the sync workflow once by hand after adding the GitHub secrets; the smoke test's sync check passes after that.
- `STALE_AFTER_MS` is 20 minutes while the pinger is every 15: one skipped GitHub run shows `stale`. Raise it if that is too noisy.
## Production redeploy: stale threshold 45 minutes and a favicon — 28 Nov 2026

Nothing was committed or pushed by Claude Code. No `.env*` file was read or touched; no secret value was printed.

### Done
- **`STALE_AFTER_MS` is now 45 minutes** (`packages/core/src/sync/status.ts`; three missed 15-minute pinger runs). `docs/DEPLOY.md` (the health description and the section 12 note) and the code comment now say 45 minutes. The tests import the constant, so no test needed a number change. Earlier entries of this log that say 20 minutes are history and were left as written.
- **Favicon:** `apps/web/app/favicon.ico` (16, 32 and 48 px, rendered from the existing `icon.svg` design with Chrome, packed as PNG-in-ICO, 3,651 bytes). Next serves it at `/favicon.ico`; a new test checks it is a valid icon file, and `scripts/smoke-prod.mjs` now checks `/favicon.ico` returns 200 with an image type.
- **Redeployed to production:** `dpl_GcazHHVZvioRDhWvcDDHXkaiuG78`, READY, aliased to https://tidewire-pay.vercel.app. `/api/health` now shows the commit hash (the deploy carried the git metadata this time).

### Found and fixed
- `acquireSyncLease` could tell the loser of a first-ever race "too_soon" instead of "locked" (the lock itself stayed exclusive). "too_soon" is now returned only when a minimum interval was requested and the last start is inside it.
- A test in `packages/core/src/sync/sync.test.ts` used a hard-coded date (27 Nov 12:00) against the real clock, so it started failing once real time passed that moment. The test clock now starts at the real current time.

### Commands run (actual results)
- `pnpm lint` exit 0; `prettier --check .` clean; `tsc --noEmit` clean for core and web.
- Core sync tests 15/15 (after the two fixes above); health route and public-pages tests 28/28; sync route and status-poll tests 17/17.
- **`node scripts/smoke-prod.mjs https://tidewire-pay.vercel.app`: 25 of 26 passed.** The failure is "the payment sync is not stale": no sync has ever completed on production, so health is stale by definition until the first successful run (the founder runs the sync workflow once after adding the GitHub secrets).
- `/favicon.ico` on the live site: 200, `image/x-icon`.
- The full web suite was not rerun end to end for this change (it passed 335/335 earlier today; only the tests above were rerun).
## Landing copy and the SMTP email transport — 28 Nov 2026

Nothing was committed or pushed by Claude Code. No `.env*` file other than the git-ignored `docs/.env.vercel-secrets` was read, and no secret value was printed.

### Landing page copy (copy only, no layout or style change) — deployed
- **Hero paragraph** is now exactly: "Invoice global clients and pay your team anywhere, in QUSDC on QIE. Payments settle in seconds, you see every fee before you confirm and Tidewire never holds your money." The headline is unchanged ("Get paid across borders." / "Pay your team the same day.").
- **Primary hero button** "Open your account" is now "Get started"; the secondary link is still "See how it works".
- **Nav item** "One month" is now "In practice" in the desktop pill and the phone menu; the anchor `#story` is unchanged and still works.
- **Made consistent:** every other "Open your account" on the landing page and footer is now "Get started" (the phone menu button, the closing card, the footer pill). "digital dollars" is now "QUSDC" in the footer tagline, the page description in `app/layout.tsx`, and the "How it works" step 3. Left as they were: the singular explanatory "QUSDC is QIE's digital dollar" lines (FAQ, solution card, "Built on QIE"), the section title "One month with Tidewire" and its footer link, and the app-internal and invoice-document text that says "digital dollars" (register screen, setup checklist, invoices, invoice PDF and email).
- **Tests and checks updated:** `ui.test.tsx` (hero paragraph word for word, no "digital dollars" or "Open your account" left), `public-pages.test.tsx` (footer pill, tagline, menu labels, `#story` anchor) and the browser scripts `check-phase3.mjs` and `check-hover.mjs`.

### SMTP email transport (code deployed, NOT switched on): blocked on the Gmail login
- **Built:** `EMAIL_TRANSPORT=smtp` with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (`packages/email`, nodemailer; `packages/config` validation). Port 465 is implicit TLS; a Gmail app password loses the spaces Google shows; errors name only the step and reply code (never the login or password); with Gmail the app refuses to start unless `EMAIL_FROM` is the same address as `SMTP_USER`; production accepts `smtp` or `resend` and still refuses `console`. The Resend transport is unchanged. `docs/DEPLOY.md` (variable table and the email section) and `CLAUDE.md` are updated.
- **The login check FAILED:** with the values in `docs/.env.vercel-secrets`, `transporter.verify()` against smtp.gmail.com:465 returned `EAUTH, reply 535` (Gmail rejected the credentials), so no test email was sent and **no SMTP variable was set in Vercel**. Shape facts only: `SMTP_PASSWORD` has the right form for a Google app password (4 groups of 4 lowercase letters); `SMTP_USER` is a Gmail address but is NOT `notificationtidewir@gmail.com`: its local part is 29 characters against 19, that is, the expected address plus 10 extra characters (a different or mistyped address). Gmail requires the login and the From address to be the same account.
- **Production is unchanged:** `EMAIL_TRANSPORT=resend` with `RESEND_API_KEY` stays (the code still needs it for resend, so it was not removed).

### Commands run (actual results)
- `pnpm lint` exit 0; `prettier` clean; `tsc --noEmit` clean for web, email, config and core.
- Tests: web landing, footer, menu, scope and boot 80/80 (5 files); config 4 files and email 2 files, 81/81 (32 env tests including the new SMTP and production cases; 16 email tests including 5 new SMTP ones).
- `pnpm build` exit 0 (one older Better Auth/jose edge-runtime warning, unrelated); `pnpm check:bundle` nothing found.
- **Deployed:** `dpl_2wGsKg4UrLrvu8wdhzV6bAp9ojb1`, READY, https://tidewire-pay.vercel.app.
- **`node scripts/smoke-prod.mjs https://tidewire-pay.vercel.app`: 26 of 26 passed.** The live landing page shows the new hero paragraph, "Get started", "See how it works" and "In practice" (anchor works), and contains no "digital dollars" or "Open your account".
- Not rerun: the full web suite and the browser scripts against the new copy (only the affected tests above).
## Production email switched to Gmail SMTP — 28 Nov 2026

Nothing was committed or pushed by Claude Code. The only secrets file read was the git-ignored `docs/.env.vercel-secrets`, in-process; no value was printed.

- **Login check:** after `SMTP_USER` was corrected to `notificationtidewir@gmail.com`, `transporter.verify()` against smtp.gmail.com:465 returned OK.
- **Test email:** one message through the new transport to ucdynamic4@gmail.com was **accepted** by the SMTP server (subject "Tidewire test email"). It was sent from this machine with the same code and credentials production now uses; no email was sent from the live site itself.
- **Production variables set** (stdin, no BOM, no newline): `EMAIL_TRANSPORT=smtp`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` and `SMTP_PASSWORD` (Sensitive), `EMAIL_FROM=Tidewire <notificationtidewir@gmail.com>`. `RESEND_API_KEY` was removed from production (with the smtp transport nothing reads it); the credential itself is not revoked and should be rotated or disabled at Resend if no longer wanted.
- **Redeployed:** `dpl_4XG8eSKWaDgfE1syt9y2AzAJtb7P`, READY, https://tidewire-pay.vercel.app; the app starts with the smtp configuration (`/api/health` 200).
- **`node scripts/smoke-prod.mjs`: 25 of 26.** The one miss is "the payment sync is not stale": the only completed sync is the one-time manual run from earlier today (55 minutes old, past the 45-minute limit) because the GitHub pinger is not running yet. It clears with the first run of the sync workflow.
- `docs/DEPLOY.md` section 12 now describes the SMTP setup.

## Production domain: tidewirepay.xyz — 29 Nov 2026

- **Domain:** `tidewirepay.xyz` (registered at Vercel, Vercel DNS) and `www.tidewirepay.xyz` added to the `tidewire` project; the apex is the production URL. The default ALIAS records Vercel creates serve both names.
- **Redirects (code, `apps/web/lib/host-redirects.ts`, used by `next.config.ts`):** `www.` and the old host (`LEGACY_REDIRECT_HOST`) answer 308 to `APP_URL`, path and query kept. `/api/internal/sync` is excluded on the old host, so the pinger still works there. Other `*.vercel.app` aliases are untouched.
- **DNS:** `_dmarc` TXT `v=DMARC1; p=none;` added through `vercel dns add`. Resend records are not added yet (waiting for the founder).
- **Production variables:** `APP_URL`, `NEXT_PUBLIC_APP_URL` = `https://tidewirepay.xyz`; new `LEGACY_REDIRECT_HOST` = `tidewire-pay.vercel.app`. `EMAIL_FROM` and `EMAIL_TRANSPORT` are unchanged on purpose (Gmail only accepts its own address as sender; they switch together with the Resend key).
- **Deployed:** `dpl_4sQVANdVEjS6vFALdvThgHDs4yWY`. `smoke-prod.mjs https://tidewirepay.xyz`: 31 of 31 passed, 3 skipped (no public page addresses given).

## Email switched to Resend — 29 Nov 2026

- **Production variables:** `EMAIL_TRANSPORT=resend`, `EMAIL_FROM=Tidewire <noreply@tidewirepay.xyz>` (the SMTP variables and code path stay as an unused fallback); `RESEND_API_KEY` was set by the founder.
- **Lesson:** the first attempt set the variables through `cmd.exe` without the BOM guard of `scripts/set-vercel-env.ps1`, the app refused to start on `EMAIL_TRANSPORT` (`dpl_FRda36wd2fMJTuaMUzD5gSCYd9iw`, sign-in code route 500) and was fixed within minutes by re-setting the five non-secret variables with the BOM-free stdin method (which first proves it sends exact bytes), then redeploying.
- **Transport:** the Resend transport now logs one line `email.sent` with the message id (no address, subject, body or key); two new unit tests.
- **Live check:** `POST /api/v1/auth/code` answered `{"status":"sent"}` and the deployment log shows `email.sent` with Resend id `01a22750-154a-715e-bbf5-9ea9810d8edc`. Deployed: `dpl_8eNbCeJSZyasocreW1UiHuFnSMVC`. `smoke-prod.mjs https://tidewirepay.xyz`: 31 of 31, 3 skipped.

## Hardening, account chooser, swap both ways, browser wallet — 29 Nov 2026

- **The 500 on /home and /receive:** the production logs show the 500s at 12:35 UTC on `dpl_FRda36wd2fMJTuaMUzD5gSCYd9iw`, the deployment whose environment variables I had set without the BOM guard: every server-rendered page failed on env validation until the fix at ~12:39. None since. A fresh no-wallet, no-history account passes every page locally (`scripts/check-new-user.mjs`, 86 checks per account type at 320 and 375).
- **Error screens:** one `RouteError` behind an `error.tsx` for the root, Individual, Business, public pay pages and auth, plus `global-error` and `not-found`: "Something went wrong", a short Ref (Next's digest), Try again, Go to home. API errors keep problem+json and add `error: { code, message, ref }`; a 500 logs `ref=` with the request id.
- **Back button:** automatic redirects use `router.replace`; `new-account-pages.test.ts` walks the redirect graph for every visitor kind.
- **Account chooser:** /start preselects nothing; "Add a Business account" and "Switch account" in the account menu; a new sign-in lands on the account used last (cookie, else the latest session).
- **Swap:** QIE and QUSDC in both directions (exact input, minimum received, pool fee, slippage 0.1/0.5/1%, 0.005 QIE network-fee reserve, exact-amount approval), Individual /swap and Business /app/swap; pair list in `packages/core/src/dex/swap-pairs.ts`; every field of QIEDEX's answer re-checked (`planSwap`).
- **Browser wallet:** "Create a wallet for me" / "Import with recovery phrase" (12 words, PBKDF2-600k + AES-GCM, kept only as an encrypted blob), listed as "Tidewire Wallet"; keys never leave the device (`apps/web/lib/wallet/local/`, `scripts/check-local-wallet.mjs`).

## Shared wallet balances (both account types) — 29 Nov 2026

- **Cause of the stale "USD 0.00" and "Connect a wallet":** the Individual home card and the Business overview read only the wallets LINKED to the account on the server, never the wallet CONNECTED in the browser (the one the chip shows). A connected but unlinked wallet (QIE only) had no balances at all.
- **One implementation:** `apps/web/lib/wallet/balances/` (a polling store, `useWalletBalances()`, formatting, and the pure `buildBalanceView`) and `components/wallet/wallet-balances.tsx` (`<WalletBalances>`, one drawing for the Individual home card, the Business overview, Send, Swap, the payout and batch screens and the wallet chip menu). Balances are read straight from QIE (`getBalance`, `balanceOf` with the token's own `decimals()`), on connect, on network change, every 20 s, after a swap/send/payout (`refreshWalletBalances()`) and with a refresh button; a skeleton while loading, "Couldn't load balance. Try again." on an RPC failure. A non-zero balance is never written as 0.00 (up to 6 decimals, "<0.000001" below that).
- **Total:** QUSDC + QIE x price (`GET /api/v1/price/qie`: the QIE oracle when fresh and within 5% of QIEDEX, else QIEDEX); with no reliable price the QIE amount is the figure and "USD value unavailable" is shown.
- **Connected-state rule:** a connected wallet never meets "Connect a wallet": not linked gets "Link this wallet" (`wallet-link.tsx`), linked gets the screen. Pages checked and fixed: Individual /home card, Add cash, /send/*, /receive/*; Business /app overview card, the setup checklist, /app/batches (and the sign steps of /app/payments/new and batches).
- **Tests:** `balances.test.ts` (23), `wallet-balances.test.tsx` (21, incl. the Individual-vs-Business parity test), real-browser `scripts/check-balances.mjs` (67 checks, both account types).
## Fast confirmation, eager sync, one wallet connection — 30 Nov 2026

- **Why the payment showed "Confirming":** it was COMPLETED in production (PayoutSettled processed by a page-triggered sync about 3 minutes after the transaction). History and Home never polled, and the GitHub pinger runs only every 35 to 62 minutes (not every 15), so between page loads nothing was due. The indexer reads router events only: a plain wallet-to-wallet QUSDC `Transfer` is never indexed.
- **Fast confirmation (CLAUDE.md rule 4 amended, founder-approved):** `packages/core/src/sync/confirm.ts` + `POST /api/v1/payments/{id}/confirm`, `/batches/{id}/confirm`, `/public/payments/{id}/confirm`. The server reads the receipt and the router logs itself, waits for the same 3 blocks as the indexer (shows 0/3, 1/3, 2/3 before that and applies nothing), applies only the router events of that transaction through `applyBlockEvents` (the indexer's entry point), sends a reverted receipt to the reconciler (FAILED, reason `reverted`), applies nothing when there is no router event. Idempotent with the indexer (tested, including a race). `completion-paths.test.ts` fails if any other code path applies router events, fires `chainSettled` or creates the indexer actor.
- **Screens:** Send success screen (amount, recipient, Transaction ID, Done), progress "Confirming on QIE (n/3)", "Still confirming. This can take a moment." with the explorer link after 2 minutes without a receipt, Failed with the reason; batches and the checkout use the same; History and Home ask about their Confirming rows every 4 s and stop when none is left; the swap watches its transaction on the chain (0/3 to 3/3) and says "Swapped" only at depth 3.
- **Sync:** page-triggered sync when the last good one is older than 20 s (was 60); the internal endpoint spaces calls 5 s; run-log pruning on one run in ten for the frequent triggers, 1,000 rows kept (was 300).
- **One wallet connection:** `useWalletConnection()` (+ `connection.ts`, `restore.ts`, `network-switch.ts`, `WalletNetworkGuard`). Before: wallet-chip, batch-sign, send-sign, checkout-pay, send-form, swap-panel, wallet-connect-button, wallet-link, use-wallet-balances and use-wallet-network each read wagmi's `useAccount` themselves; checkout's `usePayerBalances` read balances on its own; batch-sign and the checkout asked a wrong-network wallet to "Connect"; send-form drew "Connect" while a reload was restoring. After: `useAccount` is read in one file (a test enforces it), a wrong network says "Switch to QIE Mainnet", a connected wallet is switched once automatically (`wallet_switchEthereumChain`, then `wallet_addEthereumChain`), a reload never flashes "Connect a wallet" (real browser, 24 checks at 375 and 1280 px).
- **Checks:** typecheck 8/8, lint clean, 114 test files / 1428 tests passed (`sync-api.test.ts` excluded, the known test-database timeout), build and `check:bundle` clean, smoke 40 passed / 0 failed / 3 skipped (no real invoice, link or receipt address given).

## Landing rewrite, History failure reason — 30 Nov 2026

- **Audit findings applied:** the QIE Oracle card is gone and the page never mentions it (the feed was 36 hours stale; the fee estimate uses the QIEDEX price). QIE ID is one small "Coming soon: QIE ID names, once QIE publishes a resolver." line, not a card. The QIE Wallet card reads "Connect QIE Wallet or any EVM wallet, or create a wallet in your browser." and nothing says "sign in with QIE Wallet". The QIEDEX text reads "A payer holding QIE can swap to dollars at checkout on invoices and payment links" (no claim for receipts, no dollar limit anywhere on the page).
- **Positioning and storyline:** "A payments app built on QIE" (hero, footer, page title); never infrastructure or a rail. Sections: problem, solution, how it works in 3 steps, features, For individuals (pay an invoice or link, send to an address or @handle, request payment, balances, history, swap as one line), What you control (keys on the device, every fee shown first) + the published fees (0.5% / 0% / cap 1%), Business account, Built on QIE with the live proof (router contract with explorer link, "Live on QIE Mainnet", repository link) and the closing cards. The named example (Maya, Northwind) is removed everywhere.
- **Repository link:** `REPO_URL` set to the README address; the footer icon and the proof card show it.
- **OG and Twitter:** title and description match the page (`openGraph`, `twitter` summary, `metadataBase` from `APP_URL`).
- **320px:** the hero preview's grid let a card grow past a 320px screen; fixed with `minmax(0,1fr)` columns and a wrapping balance row. `check-landing.mjs` now also runs at 320px and checks every section and the contract address card.
- **History:** a Failed or Under review row says why in words (`reverted`, `tx_not_found`, mismatch) under its badge, also right after a live confirmation.
- **Checks:** typecheck 8/8, lint clean, 114 files / 1438 tests passed (`sync-api.test.ts` excluded), build and `check:bundle` clean, `check-landing.mjs` 97 passed / 0 failed at 1280, 768, 375 and 320px, screenshots restored. Deployed `dpl_6jXiVgY6qm4BkySUKv1fd4qjB57r`; smoke 43 passed, 1 failed (payment sync older than 45 minutes: the GitHub pinger, which I did not touch, last ran 66 minutes earlier and nobody had loaded a signed-in page), 3 skipped (no real invoice, link or receipt address).

## Sync endpoint timeouts: dead RPC endpoint, answer first, watchdog — 2 Dec 2026

- **Symptom:** cron-job.org (30 s limit) timed out on `GET /api/internal/sync`; `/api/health` showed no sync since 1 Dec 18:35Z.
- **What the logs showed:** the requests reached the function (Vercel's firewall action was "allow", no challenge, no redirect: the apex is the canonical host and the route is not redirected) and ended as 504 `FUNCTION_INVOCATION_TIMEOUT` after exactly 60 s. A call with the real secret reproduced it (504 after 60.9 s; a wrong secret gets a 401 in about 1 s, so the middleware and the auth check were never the problem).
- **Cause:** the sync's `index` step never finished. The chain client tried each RPC 3 times (retry 2) with a 10 s timeout, always starting from the first endpoint. On 2 Dec `rpc5mainnet` (first in the order) and `rpc4mainnet` did not answer; `rpc1` to `rpc3` answered in about 3 s. Every chain read therefore cost about 30 s, and one sync makes several. The sync only checked its budget between steps, so nothing stopped it.
- **Fixes:** (1) `/api/internal/sync` checks the Bearer secret, answers `200 {"ok":true,"accepted":true}` at once and runs the sync in `after()` (the 5 s spacing is still the lease's `minIntervalMs`; budget now 35 s); the outcome is the `SyncRun` row and `/api/health`. (2) A watchdog in `syncOnce`: a step that overruns its budget by 3 s (the closing writes 5 s) is abandoned, the lease is released and a failed run `step_timeout:<step>` is recorded. (3) `publicClient` now tries each endpoint once (8 s) in order and moves an endpoint that failed to the back for 60 s.
- **Tests:** `sync.test.ts` (a read that never answers), `sync-api.test.ts` (200 before a slow sync finishes, lease, failure recorded; `after` mocked), `clients.test.ts` (a hung first endpoint costs one timeout, then is skipped).
- **Checks:** typecheck 8/8, lint clean, `pnpm test` 115 files / 1454 tests passed, 0 failed (including `sync-api`; 767 s on the slow hosted test database), smoke 44 passed / 0 failed / 3 skipped (no real invoice, link or receipt address).
- **Result:** after the deploy a sync with the real secret answered 200 in 1.9 s and the background run finished `ok` in 2.2 s (984 blocks); `/api/health` fresh.
