# Tidewire: Instructions for Claude Code

> **This file is the single source of truth for the standing rules** (`docs/CLAUDE_CODE_INSTRUCTIONS.md` is only a pointer to it). Claude Code reads it at the start of every session. The per-milestone tasks are in `docs/CLAUDE_CODE_PROMPTS.md`.

## Environments and tooling (founder decisions, 24 Nov 2026)

- **Exactly two environments:** `local` (in-process/`hardhat node` chain 31337 + MockUSDC, hosted Neon **dev** database) and `production` (QIE Mainnet 1990 + real QUSDC). No testnet, no staging, no Docker, no fake demo build. Judges use the live mainnet app with small real amounts.
- **Node:** `engines: ">=22 <25"`; CI runs on Node 22 **and** 24. Package manager: pnpm.
- **Databases:** hosted **Neon** Postgres: one database for dev (`DATABASE_URL`) and a separate one for tests (`TEST_DATABASE_URL`). Tests must refuse to run if the two are equal or if `NODE_ENV=production`.
- **Dev email:** `EMAIL_TRANSPORT=console` prints emails to the terminal (no Mailpit); the sign-in code is in the printed Subject ("Your Tidewire code: 123456"). Production uses SMTP or Resend, with the sender set by `EMAIL_FROM`.
- **Sign-in (since 29 Nov 2026):** one email-code screen for `/login` and `/register` (Better Auth email-OTP plugin, 6 digits, hashed, 10 minutes, 5 attempts; sending limited to 5 per email and 20 per IP per hour through `/api/v1/auth/code`). A new address finishes at `/start`. Passwords survive only at `/login/password`. A wallet is optional (Home offers "Connect a wallet").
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
| `docs/HACKATHON_SCOPE.md` | **What is actually built for the hackathon** (15 CORE pages, STRETCH order, post-hackathon list). Wins over every other doc on scope |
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
4. Only the router's own events, applied through `applyChainEvent`/`applyBlockEvents` and the state machine, can move a payment to `SETTLED_ON_CHAIN`/`COMPLETED` (or a verified provider webhook in H2). Frontend-reported tx hashes move it to `SETTLING` at most. **Exactly two callers may apply those events (founder decision, 29 Nov 2026):** (a) the indexer (`packages/core/src/sync/indexer.ts`: the local worker and the serverless `syncOnce`); (b) the **fast confirmation** (`packages/core/src/sync/confirm.ts`, reached by `POST /api/v1/payments/{id}/confirm`, `/batches/{id}/confirm` and `/public/payments/{id}/confirm`), which exists so a person does not wait for the next sync. The fast confirmation never trusts the browser (the browser sends nothing, or only the public reference): the SERVER reads the transaction's receipt and the router's own logs for that block, waits for the same `CONFIRMATIONS` depth as the indexer (it only reports "n of 3" before that, and never completes earlier), keeps only the router events of that transaction, and applies them through `applyBlockEvents`, the indexer's entry point. A reverted receipt goes to the reconciler (FAILED), and a transaction with no router event applies nothing. It is idempotent with the indexer (`ChainEvent` is unique per transaction and log index and the state machine ignores a settled payment), so nothing is counted twice. `packages/core/src/payments/completion-paths.test.ts` fails if any other code path applies router events, fires `chainSettled` or creates the indexer actor.
5. A fiat payout is never COMPLETED because of a chain event.
6. All status changes go through `payments/state-machine.ts`. No direct `status:` updates anywhere else (grep check in CI).

### Security
7. No private keys, mnemonics or signing secrets in code, `.env` files committed to git, the DB, or `NEXT_PUBLIC_*` vars. The deployer key exists only in the founder's shell or in a git-ignored file (for example `.env.deploy`) when deploy scripts run. **Mainnet scripts (founder decision, 26 Nov 2026):** Claude Code may run them ONLY when the founder explicitly asks for that run in the same message, with keys loaded into the script's process environment from a git-ignored file that Claude Code never reads, opens, greps or prints (not the key, not any other value in it; addresses it prints are masked to their last 4 characters unless they are the deployed contract itself). Confirm the file is git-ignored first; clear the variables afterwards; never commit or push. Approval for one run does not carry over to the next message. **One documented exception (approved by the founder):** the worker-only **gas-drip key** (`GAS_DRIP_PRIVATE_KEY`). It holds **only QIE for network fees, never user funds or QUSDC**; it exists only in the worker's runtime secret store (never the web app, never `NEXT_PUBLIC_*`, never committed); the per-drip amount and a hard daily cap are constants in code (not config); it is topped up manually. See SECURITY_AND_COMPLIANCE.md §2 (T14) and SYSTEM_ARCHITECTURE.md ADR-005.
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

### Git (permanent rule from the founder, 25 Nov 2026)
21. **Never run `git push`. Never add a remote (`git remote add`, `git remote set-url`). Never commit unless the founder explicitly asks you to** in that message. Approval to commit once does not carry over to the next milestone. Finish a milestone, report, and leave the working tree uncommitted. Read-only git (`status`, `diff`, `log`) is fine.

### Hackathon scope and domain (founder decisions, 25 Nov 2026)
22. **Build only what `docs/HACKATHON_SCOPE.md` lists as CORE (then STRETCH, in order).** Everything it lists as POST-HACKATHON keeps its spec but is not built, and no screen may promise it. In particular there is **no server-made or custodial wallet, no gas drip and no dev-only test wallet** in the hackathon (founder decision, 29 Nov 2026: a person with no wallet may create one IN THEIR OWN BROWSER, keys never leaving the device, see pps/web/lib/wallet/local/; and Business has /app/swap): people sign up with email and connect QIE Wallet (listed first) or MetaMask, or use "Continue with QIE Wallet". The gas-drip exception in rule 7 therefore does not apply until after the hackathon.
23. **The production domain is `https://tidewirepay.xyz` (since 29 Nov 2026)**, but code still takes every absolute URL from `APP_URL` (env); the old vercel.app host is redirected through the `LEGACY_REDIRECT_HOST` env var, never written in code. Never hard-code `tidewire.app` or any other domain in code, emails, error types or tests (`apps/web/test/scope.test.ts` enforces it). Mentions of `tidewire.app` in the docs are placeholders for `APP_URL`.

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
pnpm dev                     # web (3000) + worker (indexer, pg-boss jobs); needs the dev DB migrated and, for payments, `pnpm chain:node` + `pnpm contracts:deploy:local`
pnpm db:generate             # generate the Prisma client (no database connection needed; `pnpm test` runs it first)
pnpm db:migrate              # prisma migrate deploy against DATABASE_URL (hosted Neon dev DB)
pnpm db:migrate:status       # which migrations are applied to DATABASE_URL
pnpm db:migrate:test         # migrate TEST_DATABASE_URL (the test setup also does this itself)
pnpm db:test:reset           # wipe and re-migrate the TEST database only (refuses if it equals DATABASE_URL or NODE_ENV=production)
pnpm db:seed                 # dev seed into DATABASE_URL (refuses in production; second run is a no-op)
pnpm test                    # all vitest suites (integration tests run ONLY on TEST_DATABASE_URL, ~4 min on Neon)
pnpm check:bundle            # after `pnpm build`: fails if the browser bundle contains a server secret, connection string or test-wallet code
pnpm check:a11y              # with `pnpm --filter @tidewire/web dev` running: axe on key pages, keyboard-navigation checks, screenshots to docs/screenshots/m4/
pnpm check:lighthouse [url] [--mobile]   # with a production build running (`build` then `start`): Lighthouse scores, fails below 90
node scripts/acceptance-m5.mjs   # M5 acceptance through the real UI on the local chain (needs chain:node, contracts:deploy:local and the dev server; PAYOUT_FEE_BPS=25 for a non-zero fee)
pnpm test:chain              # M6 end-to-end (not part of `pnpm test`, so its timings are not disturbed): a real Hardhat node on port 8546, the real indexer and the test DB; ~5 min on Neon. Add `--reporter=verbose` to see the timings
WORKER=1 node scripts/acceptance-m5.mjs      # the M5 journey with `pnpm dev` running the worker: the payout must reach COMPLETED on screen
DEV_LOG=<dev output file> node scripts/acceptance-m9-m10.mjs   # M9+M10 acceptance through the real UI (chain:node, contracts:deploy:local, `pnpm dev` WITH the worker writing to DEV_LOG, seeded dev DB): 25-row CSV with 3 invalid rows → fixed file → one transaction → 25 COMPLETED lines → report; dashboard numbers vs sums computed by the script; a new org's checklist; axe on /app and /app/batches; screenshots to docs/screenshots/m9-m10/
node scripts/mock-qiedex.mjs               # LOCAL ONLY: deploys the mock QIE/mQUSDC pair (MockQiedexRouter) to the running local node and serves QIEDEX-shaped /health /tokens /tokens/verified /quote /swap on :4010; prints QIEDEX_API_URL and QIEDEX_ROUTER for `pnpm dev`
node scripts/acceptance-m8b.mjs            # M8b acceptance through the real checkout UI (chain:node, contracts:deploy:local, mock-qiedex, `pnpm dev` WITH the worker and QIEDEX_API_URL/QIEDEX_ROUTER set, seeded dev DB): short of QUSDC → offer → exact swap → pay; >3% impact blocked; enough QUSDC → no offer; too little QIE; axe; screenshots to docs/screenshots/m8b/
node scripts/check-landing.mjs             # real-browser check of the landing page (needs `pnpm dev` on :3000): 375 / 768 / 1280px, no overflow, fonts loaded, hero treatment, nav highlight, mobile menu, reduced motion, axe, console errors; screenshots to docs/screenshots/reskin/
node scripts/check-wallet-order.mjs        # real-browser check that QIE Wallet is listed first on /login (needs `pnpm dev`)
node scripts/smoke-prod.mjs <baseUrl> [--invoice <url>] [--link <url>] [--receipt <url>]   # READ-ONLY production smoke test (GETs only): public pages, /api/health (db reachable, sync not stale), 404, security headers, no source maps, protected routes refuse anonymous callers, and one real invoice, payment link and receipt page. Their addresses come from the flags, SMOKE_INVOICE_URL / SMOKE_LINK_URL / SMOKE_RECEIPT_URL, or scripts/smoke-targets.json (real public page addresses only the founder has); a page with no address is reported SKIPPED, never passed
powershell -File scripts/set-vercel-env.ps1 [-DryRun]   # FOUNDER ONLY: sets every PRODUCTION variable on the linked Vercel project (asks for APP_URL, DATABASE_URL, RESEND_API_KEY, EMAIL_FROM; generates the three secrets; values go to `vercel env add` through stdin, never to disk or the screen). Claude Code never runs it with real values
node scripts/migrate-prod.mjs [--apply|--verify]   # FOUNDER ONLY, against tidewire_prod (reads PROD_DATABASE_URL from .env.mainnet in-process, never prints it): status / migrate deploy / read-only verification
node scripts/check-sync-trigger.mjs        # LOCAL real-browser check with the WORKER STOPPED: an invoice paid in QUSDC reaches "Payment received" through the status-poll sync alone (needs chain:node, contracts:deploy:local, `pnpm --filter @tidewire/web dev`, seeded dev DB)
node scripts/check-phase3.mjs              # real-browser check (needs `pnpm dev` on :3000, no sign-in): /docs /evidence /security /privacy /terms and the footer at 1280 / 768 / 375px (axe, overflow, console, 65-character text column, footer columns), the hamburger menu with mouse and keyboard only at 375 and 767px; screenshots to docs/screenshots/reskin/phase3/
node scripts/check-hover.mjs               # real-browser check (needs `pnpm dev` and the seeded dev DB): every hover effect measured, the :focus-visible twins, touch (no hover state kept), reduced motion, sidebar/table/stat-tile hover, the hidden "Send payment" button on /app/payments/new and the user menu (Escape, outside click, route change, 375px)
node scripts/check-app.mjs                 # LOCAL stack + seeded dev DB (run acceptance-m7-m8 first for rows): visits EVERY page at 1280 / 768 / 375px, screenshots to docs/screenshots/reskin/app/, axe on each, fails on horizontal overflow or console errors; also the phone tab bar and More sheet, the sidebar and the wallet chip
node scripts/demo-journey-1.mjs            # DEMO VIDEO flow 1 (local chain only): create an invoice, open the public link, pay in QUSDC, see Paid. HEADED=1 SLOW_MO=120 DEMO_PAUSE=2500 to record; STOP_AT_WALLET=1 stops before the payment is sent
node scripts/demo-journey-2.mjs            # DEMO VIDEO flow 2 (local chain + mock QIEDEX): payment link, Pay with QIE, see Paid (same flags)
node scripts/oracle-check.mjs              # READ-ONLY: the QIE price feed on mainnet (interface, age, QIEDEX cross-check) and whether the network-fee estimate would be shown or hidden right now
node scripts/acceptance-m7-m8.mjs            # M7+M8 acceptance through the real UI (needs chain:node, contracts:deploy:local, `pnpm dev` WITH the worker, seeded dev DB): invoice → send → pay at 390px → receipt, single-use / reusable / expiring links, axe on checkout and receipt; screenshots to docs/screenshots/m7-m8/
pnpm test:e2e                # playwright (M14)
pnpm chain:node              # hardhat node on :8545, mining every ~1 s so CONFIRMATIONS=3 works
pnpm contracts:test          # hardhat tests (84)
pnpm contracts:coverage      # solidity-coverage; fails unless TidewireRouter.sol is 100% lines + branches
pnpm contracts:deploy:local  # deploy MockUSDC + router to the running local node, write addresses.ts
pnpm contracts:export-abi    # artifacts → packages/chain/src/abi.ts (CI checks it is up to date)
# Mainnet (the founder runs these in their own shell, or asks Claude Code to in that same message; see rule 7 for how keys are loaded):
#   pnpm --filter @tidewire/contracts run deploy:mainnet | verify:router | feasibility:mainnet
#   pnpm --filter @tidewire/contracts exec hardhat verify-token <address> --network qieMainnet   (read-only)
pnpm typecheck && pnpm lint
```

**After ANY browser or acceptance script run (founder decision, 29 Nov 2026):** the scripts overwrite tracked screenshots under `docs/screenshots/`. Run `git status --short docs/screenshots` and restore what the run changed with `git restore -- docs/screenshots/<folder>` (only those paths; the git rule above is unchanged), so no tracked screenshot stays overwritten.

## Deployment commands (founder decisions, 27 Nov 2026)

Everything runs on **Vercel's free Hobby plan** (no Railway, no Docker, no always-on worker): the web app is deployed with the Vercel CLI, and the work the worker used to do runs as `syncOnce` (`packages/core/src/sync/`) inside serverless functions, called by `/api/internal/sync` (GitHub pinger every 15 min plus one daily Vercel cron), by the public payment-status poll and by signed-in page loads. Full setup, variables, costs and checklist: `docs/DEPLOY.md`. The founder does ALL git work (commit, push, GitHub) and sets every secret value in the Vercel dashboard (or `vercel env add` typed by hand). The `vercel` CLI is installed globally and logged in by the founder in the VS Code terminal (browser login). `.vercelignore` keeps `.env*`, keys, `.git` and build output out of uploads; `.vercel` is git-ignored. `apps/worker` stays for local development only (`pnpm dev`); production does not depend on it.

**Vercel (web, `apps/web`)**
- Allowed any time: `vercel whoami`, `vercel ls`, `vercel inspect`, `vercel logs`, `vercel env ls` (names only), `vercel deploy` (preview).
- When the founder says **"deploy"**: run `vercel deploy --prod`, then run `scripts/smoke-prod.mjs` (once it exists) against the new URL, and report the **URL, the deployment id and the smoke result**. When the founder says **"preview"**: run `vercel deploy` (preview) instead.
- `vercel rollback` only when the founder explicitly asks for it.
- The Vercel project is **not connected to the GitHub repository**: deployments happen only through the CLI, so a push never deploys anything. Never connect it (decline any "connect Git repository" prompt of `vercel link`).

**Railway: not used.** Do not run any `railway` command. There is no always-on worker in production; the sync is `syncOnce` behind `/api/internal/sync` (needs `CRON_SECRET`, which the founder sets). Never call that endpoint yourself in production and never ask for or print `CRON_SECRET`.

**After any deployment:** run `node scripts/smoke-prod.mjs <new url>` (read-only GETs; the sync check passes once the pinger or one manual sync has run) and report the result.

**Production database:** `node scripts/migrate-prod.mjs` (`--apply`, `--verify`) is run by the founder, never by Claude Code. The seed refuses production in every form (`assertSeedAllowed`).

**Forbidden, always**
- `vercel env pull`, `vercel pull`, any command that writes secrets to disk, printing or logging env values (names only, e.g. `vercel env ls`), `--token` flags, pasting or storing tokens, reading the CLIs' local auth files, `git push`, committing, adding remotes.
- Production database migrations and any mainnet transaction are run by the founder, never by Claude Code (rule 7 for mainnet scripts is unchanged).
- Never print, read aloud or copy into a file the value of any secret. Variable names, file paths and counts are fine.

## Environment variables (validated in `packages/config/src/env.ts`)

```
NODE_ENV, APP_URL
LEGACY_REDIRECT_HOST                  (optional; an old host that permanently redirects to APP_URL, except /api/internal/sync; read at build time by next.config.ts)
DATABASE_URL                          (hosted Neon dev DB; production DB in production)
TEST_DATABASE_URL                     (separate Neon test DB; must differ from DATABASE_URL; tests only)
BETTER_AUTH_SECRET, BETTER_AUTH_URL
EMAIL_TRANSPORT=console|resend|smtp   (dev: console prints emails to the terminal; production: resend or smtp)
RESEND_API_KEY, EMAIL_FROM            (production only; RESEND_API_KEY only for resend)
SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD   (EMAIL_TRANSPORT=smtp, for example Gmail smtp.gmail.com:465 with an app password; with Gmail EMAIL_FROM must be the SMTP_USER address)
GAS_DRIP_PRIVATE_KEY                  (WORKER ONLY, QIE-only key, see rule 7 exception; never in the web app env)
DEV_TEST_WALLET_ENABLED=false         (dev-only injected Hardhat test wallet; boot MUST fail if true in production or on chain 1990)
DATA_ENCRYPTION_KEY                   (32-byte base64)
CHAIN_ID                              (31337 local | 1990 QIE Mainnet; no testnet)
QIE_RPC_URLS                          (comma-separated; mainnet default order rpc5, rpc1, rpc2, rpc3, rpc4)
CONFIRMATIONS=3, INDEXER_POLL_MS=3000, INDEXER_MAX_RANGE=2000   (QIE RPCs reject eth_getLogs spans > 10,000 blocks; never set above 10000)
QIEDEX_API_URL, QIEDEX_ROUTER         (optional; LOCAL mock only: on mainnet the QIEDEX router is built in (QIE_ECOSYSTEM.md) and the API is https://api.dex.qie.digital)
FEE_ESTIMATE_CHAIN_ID                 (optional; which chain's gas price and QIE price feed the network-fee ESTIMATE reads; default CHAIN_ID; 1990 on a laptop previews what mainnet shows)
SENTRY_DSN (optional), UPSTASH_REDIS_REST_URL/TOKEN (optional)
MAINTENANCE_MODE=false
CRON_SECRET                           (32+ random characters; protects /api/internal/sync; REQUIRED in production, Vercel's cron sends it as a Bearer token)
LOCAL_PRODUCTION_CHECK=true           (LOCAL machine only: lets `next start` run a production build on the local chain; refused when VERCEL is set; never set it in Vercel)
NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_CHAIN_ID
```
Contract addresses are **not** env vars; they come from `packages/chain/src/addresses.ts` (generated by the deploy script).