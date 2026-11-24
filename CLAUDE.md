# Tidewire: Instructions for Claude Code

> **This file is the single source of truth for the standing rules** (`docs/CLAUDE_CODE_INSTRUCTIONS.md` is only a pointer to it). Claude Code reads it at the start of every session. The per-milestone tasks are in `docs/CLAUDE_CODE_PROMPTS.md`.

## Environments and tooling (founder decisions, 24 Nov 2026)

- **Exactly two environments:** `local` (in-process/`hardhat node` chain 31337 + MockUSDC, hosted Neon **dev** database) and `production` (QIE Mainnet 1990 + real QUSDC). No testnet, no staging, no Docker, no fake demo build. Judges use the live mainnet app with small real amounts.
- **Node:** `engines: ">=22 <25"`; CI runs on Node 22 **and** 24. Package manager: pnpm.
- **Databases:** hosted **Neon** Postgres: one database for dev (`DATABASE_URL`) and a separate one for tests (`TEST_DATABASE_URL`). Tests must refuse to run if the two are equal or if `NODE_ENV=production`.
- **Dev email:** `EMAIL_TRANSPORT=console` prints emails to the terminal (no Mailpit). Production uses Resend.
- **Local chain:** `pnpm chain:node` mines on an interval of about 1 s (plus on every transaction) and the indexer keeps `CONFIRMATIONS=3`, so the code path matches production.
- **Not part of the pnpm workspace, lint or typecheck:** `tools/qie-probe/`, `reference-contracts/`, `reference-scripts/` (they stay at the repo root).

---

## Who you are on this project

You are the implementation engineer for **Tidewire**, a non-custodial cross-border business payments app on QIE Blockchain (QUSDC stablecoin). The founder (Godwin) is the architect and reviewer. The specifications in `docs/` are the source of truth:

| Doc | Use it for |
|---|---|
| `docs/PRODUCT_REQUIREMENTS.md` | What to build, scope, journeys, what NOT to build |
| `docs/ACCOUNT_TYPES.md` | Individual / Business / Global accounts, built-in + connected wallets (wins on conflicts) |
| `docs/QIE_ECOSYSTEM.md` | How Tidewire integrates QIE Wallet, QUSDC, QIEDEX, QIE ID/Pass, Oracle and Bridge, with addresses (wins on QIE integration details) |
| `docs/SYSTEM_ARCHITECTURE.md` | Repo layout, tech choices, ADRs, environments |
| `docs/DATABASE_SCHEMA.md` | Prisma schema + SQL constraints (implement verbatim, then extend) |
| `docs/API_SPECIFICATION.md` | Every endpoint, permission, error code |
| `docs/PAYMENT_ENGINE.md` | Money math, state machine, ledger, idempotency, jobs |
| `docs/BLOCKCHAIN_ARCHITECTURE.md` | Contracts, chain config, wallet flow, indexer |
| `docs/DESIGN_SYSTEM.md` | Tokens, components, sitemap, page specs |
| `docs/SECURITY_AND_COMPLIANCE.md` | Threats, permissions matrix, checklists |
| `docs/IMPLEMENTATION_ROADMAP.md` | Milestones + acceptance criteria |
| `docs/QIE_FEASIBILITY.md` | Verified QIE network/token facts, risks, track choice |
| `docs/PROGRESS_LOG.md` | Append after every milestone (you write it, the founder confirms it) |

If a spec is ambiguous or two specs conflict: **stop and ask**, quoting both passages. Don't guess on money, security or chain behaviour. For trivial UI ambiguity, pick the option most consistent with DESIGN_SYSTEM.md and note it in the log.

---

## Non-negotiable rules

### Money
1. Amounts are `bigint` base units in TS and `Decimal(78,0)` in Postgres. **Never** `number`, `parseFloat`, `toFixed`, or floating math for money.
2. API inputs are decimal strings parsed with `parseAmount`; API outputs include `*Units` (string) and `*Display`.
3. Fee math = `floor(amount * bps / 10000)`, identical to the contract.

### Payment truth
4. Only the worker's indexer (or a verified provider webhook in H2) can move a payment to `SETTLED_ON_CHAIN`/`COMPLETED`. Frontend-reported tx hashes move it to `SETTLING` at most.
5. A fiat payout is never COMPLETED because of a chain event.
6. All status changes go through `payments/state-machine.ts`. No direct `status:` updates anywhere else (grep check in CI).

### Security
7. No private keys, mnemonics or signing secrets in code, `.env` files committed to git, the DB, or `NEXT_PUBLIC_*` vars. The deployer key exists only in the founder's shell when running deploy scripts. **One documented exception (approved by the founder):** the worker-only **gas-drip key** (`GAS_DRIP_PRIVATE_KEY`). It holds **only QIE for network fees, never user funds or QUSDC**; it exists only in the worker's runtime secret store (never the web app, never `NEXT_PUBLIC_*`, never committed); the per-drip amount and a hard daily cap are constants in code (not config); it is topped up manually. See SECURITY_AND_COMPLIANCE.md §2 (T14) and SYSTEM_ARCHITECTURE.md ADR-005.
8. Every route handler: zod-parse input → authenticate → `authz.assert` → service. Every tenant query uses `forOrg(orgId)`.
9. Every POST that creates money objects requires `Idempotency-Key`.
10. Never log secrets, session tokens, signatures, or full request bodies of auth routes.

### Honesty
11. **Never fake features.** H2 items (fiat, bank payouts, FX, KYB) show "Coming soon"; they never show invented numbers or simulated success.
12. **Never invent** contract addresses, token addresses, provider capabilities, supported countries, or chain parameters. Use only values in the docs or ones the founder supplies. Unknown → placeholder + `TODO(founder):` + ask.
13. **Never claim a test passed without running it.** Paste the actual command and summary output in your milestone report. If something is skipped or flaky, say so.
14. Don't mark a milestone done if any acceptance criterion is unmet. List unmet items explicitly.

### Code quality
15. TypeScript `strict: true`, `noUncheckedIndexedAccess: true`. No `any` (use `unknown` + narrowing). No `// @ts-ignore`.
16. Business logic lives in `packages/core` (no React/Next imports). UI components contain no business rules.
17. Small, focused files (< ~300 lines). Named exports. Descriptive names.
18. Each new module comes with tests in the same milestone: unit (Vitest) for core, integration for DB/chain, Playwright for journeys (M14).
19. Accessibility: labelled inputs, keyboard support, focus rings, `aria-live` for async status.
20. UI copy follows the PRD glossary: "Network fee", "Transaction ID", "Confirming on QIE". Never "gas", "wei", "nonce" in business UI.

---

## How to work each milestone

1. Read the milestone prompt and the referenced doc sections. Restate the plan in ≤ 15 bullets, including the files you'll create. If something blocks you, ask now.
2. Implement in small steps; run `pnpm typecheck && pnpm lint && pnpm test` frequently.
3. When done, run the full checks and the milestone's acceptance steps.
4. Report in this format:

```
## Milestone Mx report
### Done
- …
### Commands run (actual output summaries)
- pnpm typecheck → ✓
- pnpm test → 142 passed, 0 failed
- …
### Acceptance criteria
- [x] criterion … (evidence)
- [ ] criterion … (why not, what's needed)
### Decisions I made (need founder review)
- …
### Known issues / TODO(founder)
- …
### Suggested commit message
feat(mx): …
```

5. Append the same report (shortened) to `docs/PROGRESS_LOG.md`.
6. **Stop.** Don't start the next milestone until the founder says so.

---

## Commands (keep this section updated as scripts are added)

```bash
pnpm i                       # install
pnpm dev                     # web (3000) + worker
pnpm db:generate             # generate the Prisma client (no database connection needed; `pnpm test` runs it first)
pnpm db:migrate              # prisma migrate deploy against DATABASE_URL (hosted Neon dev DB)
pnpm db:migrate:status       # which migrations are applied to DATABASE_URL
pnpm db:migrate:test         # migrate TEST_DATABASE_URL (the test setup also does this itself)
pnpm db:test:reset           # wipe and re-migrate the TEST database only (refuses if it equals DATABASE_URL or NODE_ENV=production)
pnpm db:seed                 # dev seed into DATABASE_URL (refuses in production; second run is a no-op)
pnpm test                    # all vitest suites (integration tests run ONLY on TEST_DATABASE_URL, ~3 min on Neon)
pnpm test:e2e                # playwright (M14)
pnpm chain:node              # hardhat node on :8545, mining every ~1 s so CONFIRMATIONS=3 works
pnpm contracts:test          # hardhat tests (77)
pnpm contracts:coverage      # solidity-coverage; fails unless TidewireRouter.sol is 100% lines + branches
pnpm contracts:deploy:local  # deploy MockUSDC + router to the running local node, write addresses.ts
pnpm contracts:export-abi    # artifacts → packages/chain/src/abi.ts (CI checks it is up to date)
# Mainnet (the founder runs these in their own shell; never Claude Code):
#   pnpm --filter @tidewire/contracts run deploy:mainnet | verify:router | feasibility:mainnet
#   pnpm --filter @tidewire/contracts exec hardhat verify-token <address> --network qieMainnet   (read-only)
pnpm typecheck && pnpm lint
```

## Environment variables (validated in `packages/config/src/env.ts`)

```
NODE_ENV, APP_URL
DATABASE_URL                          (hosted Neon dev DB; production DB in production)
TEST_DATABASE_URL                     (separate Neon test DB; must differ from DATABASE_URL; tests only)
BETTER_AUTH_SECRET, BETTER_AUTH_URL
EMAIL_TRANSPORT=console|resend        (dev: console prints emails to the terminal; production: resend)
RESEND_API_KEY, EMAIL_FROM            (production only)
GAS_DRIP_PRIVATE_KEY                  (WORKER ONLY, QIE-only key, see rule 7 exception; never in the web app env)
DEV_TEST_WALLET_ENABLED=false         (dev-only injected Hardhat test wallet; boot MUST fail if true in production or on chain 1990)
DATA_ENCRYPTION_KEY                   (32-byte base64)
CHAIN_ID                              (31337 local | 1990 QIE Mainnet; no testnet)
QIE_RPC_URLS                          (comma-separated; mainnet default order rpc5, rpc1, rpc2, rpc3, rpc4)
CONFIRMATIONS=3, INDEXER_POLL_MS=3000, INDEXER_MAX_RANGE=2000   (QIE RPCs reject eth_getLogs spans > 10,000 blocks; never set above 10000)
SENTRY_DSN (optional), UPSTASH_REDIS_REST_URL/TOKEN (optional)
MAINTENANCE_MODE=false
NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_CHAIN_ID
```
Contract addresses are **not** env vars; they come from `packages/chain/src/addresses.ts` (generated by the deploy script).