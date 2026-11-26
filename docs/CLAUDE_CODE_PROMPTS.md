# Tidewire: Claude Code Prompt Sequence

> **Hackathon scope (25 Nov 2026): [`HACKATHON_SCOPE.md`](./HACKATHON_SCOPE.md) wins over every prompt below.** Build only its 15 CORE pages (then STRETCH, in order). Order: M4 → M5 → M6 → M7 → M8 → M8b → M9 → M10 → M14-lite → M15, then STRETCH M5b. Prompts 12, 13, 13b and 14 (M11, M12, M12b, M13) are **after hackathon**. Embedded wallet, gas drip and the dev test wallet are **after hackathon**. Every absolute URL comes from `APP_URL` (the production domain is undecided). Claude Code never runs `git push`, never adds a remote and never commits unless you explicitly ask (CLAUDE.md rule 21).
>
> Paste these into Claude Code in VS Code **one at a time**, in order. Wait for each milestone report, review it, run the app yourself, tell Claude Code to commit if you are happy, then paste the next one.
> Each prompt is self-contained and points Claude Code at the right spec sections, so you never need to re-explain the project.

---

## Before you start (one-time setup on your machine)

1. Install **Node 22 or 24** (the repo uses `engines: ">=22 <25"`), **pnpm** (`npm i -g pnpm`), **Git**, and the **Claude Code** extension in VS Code. **Docker is not used.**
2. Install **QIE Wallet** (browser extension) and **MetaMask** for testing. Tidewire is **mainnet-only** (no testnet): local development uses the in-process Hardhat chain, and anything on QIE Mainnet uses real money, so keep amounts tiny.
3. The repo folder already exists and is a git repository (no GitHub remote yet; add it later). Open it in VS Code. Create **two hosted Neon Postgres databases**, one for dev and one for tests, and put both connection strings in a local `.env` (`DATABASE_URL`, `TEST_DATABASE_URL`). The `.env` is never committed.
4. `docs/`, the root `CLAUDE.md` (the single source of truth; `docs/CLAUDE_CODE_INSTRUCTIONS.md` is only a pointer to it), `reference-contracts/`, `reference-scripts/` and `tools/qie-probe/` are already in the repo root. Keep them there.
5. Create separate wallets: a *deployer* (holds a little real QIE for network fees plus about 1 QUSDC for the feasibility write test), a *recipient* (your own second wallet, used as FEASIBILITY_RECIPIENT) and a *treasury* (fee recipient). Never paste a private key into Claude Code chat; you'll set it in your own terminal when deploying.
6. Create a GitHub repo and push when **you** decide to, from your own terminal (Claude Code never pushes or adds remotes).

> Tip: start each Claude Code session with "Read CLAUDE.md." If a session gets long and confused, start a fresh one. The docs carry all the context.

---

## Prompt 0: Orientation (no code)

```
Read CLAUDE.md and every file in docs/. Do not write any code yet.

Then give me:
1. A 10-bullet summary of what Tidewire is and what H0 includes and excludes.
2. Any contradictions or gaps you found between the docs (quote the passages).
3. Questions you need answered before Milestone M0. Keep them focused, max 8.
4. Your confirmation that you understand the non-negotiable rules in CLAUDE.md (money as bigint, indexer-only completion, no faked features, no invented addresses, never claim tests passed without running them).
```

*(Answer its questions, and update the docs if needed before continuing.)*

---

## Prompt 1: M0 Foundation

```
Implement Milestone M0 (docs/IMPLEMENTATION_ROADMAP.md) following CLAUDE.md.

Build the monorepo exactly as in docs/SYSTEM_ARCHITECTURE.md §2:
- pnpm workspaces + Turborepo. Packages: apps/web (Next.js 15 App Router, React 19, TS strict, Tailwind v4), apps/worker (Node 22/24 + tsx), packages/core, packages/db, packages/chain, packages/contracts (leave empty for M1), packages/email, packages/config.
- packages/config: shared tsconfig base (strict, noUncheckedIndexedAccess), ESLint flat config, Prettier, and src/env.ts with zod validation of every variable listed in CLAUDE.md (server and client schemas separated; the app must crash at boot with a clear message if one is missing).
- ESLint rules: import boundaries (packages/core cannot import next/react/apps), ban parseFloat/Number( and the Math.* functions inside packages/core/src/{money,payments,ledger,invoices}.
- **No Docker, no docker-compose, no Mailpit.** The database is hosted Neon: `DATABASE_URL` (dev) and `TEST_DATABASE_URL` (tests) come from `.env`; the test setup must refuse to run if they are equal, missing, or `NODE_ENV=production`. Dev email uses `EMAIL_TRANSPORT=console` (emails are printed to the terminal). First verify against Neon's current docs whether Prisma migrate and pg-boss need the direct (non-pooled) connection string, and if so add the env vars for it.
- Root `package.json` has `engines: { "node": ">=22 <25" }`. `pnpm-workspace.yaml`, ESLint ignores and tsconfig excludes must **exclude `tools/qie-probe`, `reference-contracts` and `reference-scripts`** (they stay at the repo root, outside the workspace).
- Vitest workspace config; one smoke test per package.
- Root scripts from CLAUDE.md "Commands" (stub the ones that belong to later milestones with a clear "available from Mx" message).
- GitHub Actions CI on a **Node 22 and Node 24 matrix**: install, typecheck, lint, test. DB tests in CI use a GitHub Actions Postgres service container (not the founder's Neon test database, so the two matrix jobs never share one database).
- apps/web shows a placeholder page "Tidewire: coming soon" at /, and /api/health returns {ok, version, commit}.
- Create docs/PROGRESS_LOG.md with a header and your M0 entry.
- .gitignore must include .env*, except .env.example (which you create with every variable and safe dev defaults; no secrets).

Acceptance: on a clean clone with `.env` filled in, `pnpm i && pnpm typecheck && pnpm lint && pnpm test && pnpm dev` all work on Node 22 and Node 24 (there is no `db:up` and no Docker). Show me the real command output. Then stop and give the milestone report.
```

---

## Prompt 2: M1 Smart contracts

```
Implement Milestone M1 following docs/BLOCKCHAIN_ARCHITECTURE.md (all of §4–§6) and CLAUDE.md.

1. packages/contracts as a Hardhat 2 project with @nomicfoundation/hardhat-viem, OpenZeppelin Contracts 5.1.0, Solidity 0.8.24, optimizer 200, evmVersion "paris". Pin TypeScript 5.6.x in this package (ts-node breaks on TS 7). Use --legacy-peer-deps if npm complains.
2. Copy TidewireRouter.sol and contracts/test/MockUSDC.sol EXACTLY from docs/BLOCKCHAIN_ARCHITECTURE.md §4.1–4.2. Do not change the contract logic. If you believe something is wrong, explain it and wait for my decision.
3. Write the full test suite from §5 (hardhat-viem + chai), including the randomized 200-iteration tests and the front-run-resistance test. Add solidity-coverage and reach 100% line and branch coverage on TidewireRouter.
4. scripts/deploy.ts per §6 (MockUSDC on local Hardhat only when SETTLEMENT_TOKEN is unset; abort on mainnet when unset, never deploy MockUSDC to mainnet). Write deployments/{chainId}.json and generate packages/chain/src/addresses.ts.
5. scripts/export-abi.ts → packages/chain/src/abi.ts (as const).
6. scripts/verify-token.ts <address> --network <net>: checks code exists, symbol, decimals, totalSupply, prints a report.
6b. Copy reference-scripts/feasibility.ts into packages/contracts/scripts/ unchanged and make sure `FEASIBILITY_WRITE=1 npx hardhat run scripts/feasibility.ts` passes locally. Add @nomicfoundation/hardhat-verify with a Blockscout customChain for qieMainnet (see BLOCKCHAIN_ARCHITECTURE.md §6).
7. packages/chain: chains.ts (qieMainnet 1990 and hardhat 31337, via viem defineChain with all RPCs from §1; no testnet), clients.ts (fallback transport), explorer.ts.
8. Root scripts: chain:node (a Hardhat node configured with `mining: { auto: true, interval: 1000 }`, so blocks are mined every ~1 s and on every transaction), contracts:test, contracts:deploy:local, contracts:export-abi.
9. Log gas usage for pay, payout, batchPayout(10/50/200) into docs/PROGRESS_LOG.md.

Do NOT send any transaction to QIE Mainnet yourself. When everything passes on local Hardhat, give me the exact PowerShell commands to run in my own terminal for: (a) the read-only mainnet feasibility run, (b) the mainnet feasibility write test (tiny amounts, real QUSDC, FEASIBILITY_RECIPIENT = my second wallet), (c) verification of the feasibility test router (I will set DEPLOYER_PRIVATE_KEY in my shell). Then stop and report.
```

*(Founder: run the mainnet feasibility write test yourself, try verification, then tell Claude Code the result so it records it in the progress log.)*

---

## Prompt 3: M2 Domain core and database

```
Implement Milestone M2 following docs/DATABASE_SCHEMA.md, docs/PAYMENT_ENGINE.md and CLAUDE.md.

PREREQUISITE (met): the founder approved the TRANSFER / INTERNAL_TRANSFER ledger postings, the new ledger accounts and the receiver-side mirror payment (`mirrorOfId String? @unique`, `ref = keccak256(ref, "mirror")`) on 24 Nov 2026; they are marked APPROVED in PAYMENT_ENGINE.md §5 and the field is in DATABASE_SCHEMA.md. Implement them as written; if anything in them looks wrong, stop and ask me.

1. packages/db: implement the Prisma schema from DATABASE_SCHEMA.md §2 verbatim (leave the Better Auth tables as specified; they'll be reconciled in M3). Add the raw SQL migration from §3. Resolve the cascade-vs-immutable-trigger note by removing cascades that would touch immutable tables, and explain what you changed.
2. packages/db/src/money.ts: Decimal ⇄ bigint helpers. packages/db/src/tenant.ts: forOrg(orgId) Prisma extension (§4).
3. packages/core modules, each with tests listed in PAYMENT_ENGINE.md §9:
   - money/ (parseAmount, formatAmount, mulBps, mulMilli, sum)
   - invoices/totals.ts (§1.2)
   - payments/state-machine.ts: transition table from §3.1 as DATA (including late settlement of EXPIRED/FAILED/CANCELLED → UNDER_REVIEW, and the audited ADMIN exits UNDER_REVIEW → SETTLED_ON_CHAIN → COMPLETED and UNDER_REVIEW → FAILED, §3.5, reason required); transition(ctx, paymentId, trigger, payload) runs in a transaction with SELECT … FOR UPDATE, writes PaymentEvent and AuditLog, and enqueues outbox jobs. The chainSettled idempotent no-op is required.
   - payments/matching.ts (§3.3: any different amount, smaller or larger, is a mismatch), payments/parents.ts (§3.4: no partial payments in H0; PARTIALLY_PAID is never set)
   - ledger/ (accounts, post() with balance check, CASH-BASIS postings per ADR-007: IN settlement credits org:revenue_collected for invoices AND payment links; sending or cancelling an invoice posts nothing; OUT settlement; the approved TRANSFER and INTERNAL_TRANSFER postings) (§5)
   - authz/permissions.ts (SECURITY_AND_COMPLIANCE.md §3) + assert()
   - idempotency/ (§6.1) as a reusable wrapper for route handlers
   - audit/ (write helper)
   - Service context type: { db, actor, orgId?, clock, chain, logger, jobs }
4. Integration tests against the hosted Neon **test** database (TEST_DATABASE_URL; in CI a Postgres service container), migrated in globalSetup, refusing to run if it equals DATABASE_URL: ledger trigger rejects unbalanced entries; tenant isolation; state machine under concurrency (two parallel chainSettled calls → one ledger transaction).
5. mulBps parity test: start an in-process Hardhat node, deploy MockUSDC + TidewireRouter with fee 50 bps, compare quoteCollection vs mulBps on 1,000 random amounts.
6. Seed script per DATABASE_SCHEMA.md §5 (refuses to run in production).

Then stop and report with real test output.
```

---

## Prompt 4: M3 Auth, organizations, onboarding, wallets

> **Status (25 Nov 2026): M3 was built to the hackathon trims (Individual and Business only, no 2FA, no team invites, no Global) and is awaiting founder review. Decided by the founder: the embedded (built-in) wallet, `POST /api/v1/wallets/embedded`, "create the wallet after email verification", the gas drip and the dev-only test wallet are AFTER HACKATHON** (`docs/EMBEDDED_WALLET_RESEARCH.md` is kept for then). For the hackathon the onboarding step is "Connect your wallet": QIE Wallet first, MetaMask second, a "Get QIE Wallet" link if none is installed. The embedded-wallet bullets and the built-in-wallet wording in step 8 and the Acceptance paragraph below are superseded. Everything else below is done; see `docs/HACKATHON_SCOPE.md`, `docs/ACCOUNT_TYPES.md` §7b and the M3 entry in `docs/PROGRESS_LOG.md`.

```
Implement Milestone M3 following docs/ACCOUNT_TYPES.md (§1, §2, §4, §6, §7 — this doc wins on conflicts), docs/API_SPECIFICATION.md §2–3, docs/SECURITY_AND_COMPLIANCE.md §4, docs/QIE_ECOSYSTEM.md §2 and §5, docs/DESIGN_SYSTEM.md (auth + onboarding pages) and CLAUDE.md.

0. Account types & wallets first:
   - Apply the schema additions from ACCOUNT_TYPES.md §6 (AccountType, handles, parentId, WalletKind, GROUP_ADMIN, GasDrip). **The `TRANSFER` / `INTERNAL_TRANSFER` payment kinds and `Payment.mirrorOfId` were already applied in M2** (with the postings, mirror payment and tests), so only the remaining additions need a new migration. M2 also did not create passwords for the seed users: when Better Auth is in, extend `pnpm db:seed` to create their `Account` rows with hashes from Better Auth (`Password123!`, dev only), and add the new organization columns to the seed. Also from M2: the indexer (M6) hands every decoded router event to `applyChainEvent()` and nothing else (it records the `ChainEvent`, applies the right transition, never throws for a legitimate event, and holds an unsettleable INTERNAL_TRANSFER in `UNDER_REVIEW`); mismatched events are recorded without changing the payment, and strays land in `UnmatchedIncoming` (a merchant-facing list for a later milestone); and the raw Prisma client is lint-restricted, so web/server code reaches data through core services.
   - /register step 1 shows three cards in this exact order: Individual, Business, Global. Fields per type (§1). Individuals must choose an @handle (availability check endpoint).
   - Embedded wallet: research the current docs of Privy, Dynamic, thirdweb and Web3Auth and tell me which ones support a custom EVM chain with chain ID 1990 AND a local custom chain (31337), are non-custodial, and allow key export. Recommend one with evidence (links), then WAIT for my approval before integrating it. If the chosen provider cannot use chain 31337, local development uses a dev-only injected test wallet (Hardhat accounts) behind `DEV_TEST_WALLET_ENABLED`; boot must FAIL if that flag is true when NODE_ENV=production or the chain is 1990, the test-wallet code must not be in production bundles, and a test must assert this (ACCOUNT_TYPES.md §4.1).
   - After approval: create the built-in wallet automatically after email verification, register it via POST /api/v1/wallets/embedded, and keep "connect QIE Wallet / MetaMask instead" as the SECONDARY option (the built-in wallet is the default).
   - "Continue with QIE Wallet" is a REAL login method: POST /api/v1/auth/wallet/challenge and /login (SIWE-style message, chain 1990, single-use 10-minute nonce, viem verifyMessage), linked to the Better Auth user, shown as the first wallet option on /login and /register. It never bypasses email verification before payments. Verify the Better Auth session-creation API from the installed version.
   - QIE ID / QIE Pass adapter (packages/core/src/identity/qie-id.ts, QIE_ECOSYSTEM.md §5): resolveName, reverseLookup, getPassStatus behind an interface; until QIE's real API details are in PROGRESS_LOG it returns null / 'unknown' and the UI shows NO badges.
   - Every signup creates an Organization (personal org for Individuals). Route after onboarding: Individual → /home, Business → /app, Global → /app?view=group (group pages come in M12b; show a placeholder).

1. Better Auth in apps/web with the Prisma adapter: email+password, required email verification, password reset, and the 2FA plugin later (M12). Do NOT use its organization plugin: Organization, Membership, Invitation and OrgRole are OUR OWN tables (ADR-006). Generate its schema and reconcile it with packages/db (keep our User fields). Verify the current Better Auth APIs from node_modules types; don't rely on memory. If a plugin you need is missing or broken, tell me before switching approach.
2. packages/email: React Email templates (verify email, reset password, invitation placeholder) in the Tidewire style (tokens from DESIGN_SYSTEM.md). Dev transport is EMAIL_TRANSPORT=console (the email is printed to the terminal); prod uses Resend.
3. Pages: /register, /login, /verify-email, /forgot-password, /reset-password (centered card layout, accessible forms, inline password rules, generic login errors).
4. middleware.ts: protect /app/*, redirect unverified users to /verify-email, add the security headers from SECURITY §6.
5. Endpoints: GET/PATCH /api/v1/me, POST /api/v1/me/active-org, POST /api/v1/orgs (creates the OWNER membership and ledger accounts), GET/PATCH /api/v1/orgs/current, wallet challenge + verify + list + patch + delete (API_SPECIFICATION §3 Wallets). The challenge nonce is single-use with a 10-min expiry, and the signature is verified with viem verifyMessage.
6. Route-handler toolkit in apps/web/lib/api: handler(spec) wrapper that does requestId, rate limit, auth, zod parse, authz, idempotency, and problem+json error mapping. Every later endpoint must use it.
7. wagmi config with the injected connector (EIP-6963), QIE Wallet surfaced first (rdns 'me.qiewallet'), and chain switching with the 4902 → addEthereumChain fallback (BLOCKCHAIN_ARCHITECTURE §7). WalletConnectButton component with all states.
8. /onboarding: 3 steps (details → "Your Tidewire wallet is ready" with the built-in wallet as the default receiving wallet, plus a secondary "Use my own wallet instead" that connects and verifies one by signature → done), per ACCOUNT_TYPES.md §2 and §4.
9. Tests: every endpoint (happy path + authz denial + validation), nonce replay rejected for wallet linking AND wallet login, unverified user can't create an org payment (add a guard used by later milestones), DEV_TEST_WALLET_ENABLED fails the boot in production, the QIE ID adapter returns null/'unknown' and shows no badge.

Acceptance: I can register, read the verification email in the terminal where the app runs (EMAIL_TRANSPORT=console), verify, log in with email and again with "Continue with QIE Wallet", create an org, and get a wallet (built-in, or the dev test wallet on the local Hardhat node, chain 31337) or connect + verify one using MetaMask. Give me the exact steps to test this manually, then stop and report.
```

---

## Prompt 5: M4 App shell and design system

```
Implement Milestone M4 following docs/DESIGN_SYSTEM.md §1–3 and the marketing rows of §5.
SCOPE: docs/HACKATHON_SCOPE.md wins over this prompt. Build the shell and components needed by its 15 CORE pages only. Landing is the only marketing page (pricing, about, contact and legal are after hackathon, so skip items in point 4 other than landing and the footer). In point 3 create placeholders only for the CORE /app routes (dashboard, payments, payments/new, batches, recipients, invoices, invoices/new, links) and keep the sidebar to those; do not add Team, Treasury, Reports, Customers, Notifications or Settings entries. No screen may promise a built-in wallet. Absolute URLs come from APP_URL.

1. apps/web/app/tokens.css exactly as in §2, mapped into Tailwind v4 theme variables. Fonts via next/font (geist package for Geist + Geist Mono; Instrument Serif for marketing display only). tabular-nums on all amounts.
2. Install shadcn/ui primitives and restyle them to the tokens. Build every component listed in §3 "Primitives" and these app components: AppShell (sidebar with all /app routes from §4, collapsible below 1024px into a Sheet), OrgSwitcher, NotificationsBell (static for now), UserMenu, StatusBadge (single source of the status table), AmountDisplay, MoneyInput, FeeBreakdown, TxLink, PaymentTimeline, EmptyState, ErrorState, page skeletons, CommandMenu (⌘K navigation only).
3. /app routes: create every page from the sitemap as a placeholder using AppShell + the correct title + an EmptyState, so navigation is complete.
4. Marketing: landing, pricing, about, contact (form → stored + emailed), legal/terms, legal/privacy (clearly marked "Draft: to be reviewed by counsel"). Landing copy per §5. Pricing reads fee bps from packages/chain config, not hard-coded text. The footer has the non-custodial disclaimer from PRODUCT_REQUIREMENTS §9.
5. A dev-only /app/_design route showing every component in every state (loading, disabled, error, all status badges).
6. No gradients, no emojis in UI, no coin icons. Follow the voice guidance.

Acceptance: Lighthouse ≥ 90 on landing (paste the scores), keyboard-only navigation works through the shell, axe shows no serious violations on /app/_design. Then stop and report with screenshots described or saved to docs/screenshots/m4/.
```

---

## Prompt 6: M5 Recipients and single payouts

```
Implement Milestone M5 following docs/API_SPECIFICATION.md §4 and §7, docs/PAYMENT_ENGINE.md §4.2–4.3, docs/BLOCKCHAIN_ARCHITECTURE.md §7 (checkout tx flow), and the Recipients / Send payment / Payment details rows of DESIGN_SYSTEM.md §5.
SCOPE: docs/HACKATHON_SCOPE.md wins. Pages: /app/recipients (list + add/edit/archive in dialogs, no recipient details page), /app/payments/new, and the payment detail DRAWER on /app/payments (no /app/payments/[id] page). Skip point 2 (recipient verification and /v/[token]) and the recipient details/edit pages: they are after hackathon.

1. Recipients: services + endpoints + pages (list with search/filters, add dialog, details, edit, archive). Changing a wallet address resets verification, writes an audit log, and creates a security notification record (email delivery comes in M11).
2. Recipient verification: request endpoint, public /v/[token] page where the recipient connects their wallet and signs an ownership message, POST verifies and sets verifiedAt.
3. Payout services: quote (reads payoutFeeBps from the router with a 60s cache), create (approval rule: if amount ≥ org threshold → PENDING_APPROVAL; approval UI comes in M12 but the status must be set correctly now), submitted (→ SETTLING only), cancel.
4. apps/web/lib/wallet/tx.ts: reusable flow: pre-flight balance checks (token + native) → allowance → approve EXACT amount → simulateContract → writeContract → report the hash to the server. Decode custom errors (AlreadySettled, TokenNotAllowed, EnforcedPause, ERC20InsufficientAllowance/Balance) into friendly copy. User rejection (4001) shows the calm cancel message.
5. /app/payments/new stepper and /app/payments/[id] details page (polls every 3s while SETTLING).
6. Tests: services (unit + integration), endpoint authz, tx.ts error decoding (unit with mocked viem errors).

Acceptance: on the local Hardhat node with the seed data, I can create a recipient and send 10.00 MockUSDC from MetaMask; the payment reaches SETTLING (COMPLETED comes in M6). Stop and report.
```

---

## Prompt 6b: M5b Individual account experience

> **STRETCH (HACKATHON_SCOPE.md §3): start only after M15 in the hackathon order is done.** Order inside it: `/home` (send/receive), then `/home/swap` (QIEDEX), then the individual activity page. The gas drip (point 7) and the built-in wallet are **after hackathon**: ignore them and the "built-in" wording below; individuals sign with their connected QIE Wallet or MetaMask. Bills, Cards, Add cash, Services and Profile pages are after hackathon (at most a Coming-soon entry).

```
Implement Milestone M5b following docs/ACCOUNT_TYPES.md §3 (layout + behaviour table), §4.3 (gas drip option A), §7 (handles, transfers, home endpoints) and CLAUDE.md.
SCOPE: docs/HACKATHON_SCOPE.md wins. Skip point 7 (gas drip) and sign with the connected wallet only. Build /home (Send, Receive), then /home/swap, then the activity page; Bills/Cards/Services/Profile/Add cash are after hackathon.

1. /home for INDIVIDUAL accounts: top bar (@handle, single "Digital dollars" segment, notifications bell), dark balance card (Total balance with hide/show eye, USD ▸ sheet, Assets ▸ sheet, Scan), four round action tiles (Send, Bills, Add cash, Receive), Recent activity with View all, bottom nav (Home, Services, Cards, Profile). Mobile-first; centered 480px on desktop. Use OUR design tokens, not the reference app's branding.
2. Send: to @handle (live lookup showing name + verified badge), wallet address, or scanned QR → amount (MoneyInput) → review (FeeBreakdown + network fee) → sign with the built-in or connected wallet (reuse lib/wallet/tx.ts with router.payout) → live status. Creates a TRANSFER payment.
3. Receive: QR (tidewire:@handle?amount=), @handle, address, copy/share, optional amount request, "Create payment link".
4. Add cash: "Receive from another wallet" + a step-by-step "Get QUSDC" guide (bridge USDC → QUSDC, QIEDEX link). Card/bank top-up shows "Coming soon".
5. Bills and Cards: honest Coming-soon sheet/page with a waitlist button. NO fake balances, card numbers or billers.
6. Services tab (payment links, request money, Upgrade to Business) and Profile tab (wallets incl. key export via the provider, security, notifications, sign out).
7. Gas drip (option A, the founder-approved documented exception, ADR-005): worker job sends a small fixed amount of QIE once per verified user with an embedded wallet; the key (`GAS_DRIP_PRIVATE_KEY`) holds ONLY QIE, lives only in the worker env (never the web app env schema, never NEXT_PUBLIC_*), the per-drip amount and the hard daily cap are CONSTANTS IN CODE (not config), plus an off switch; alert when the faucet balance is low; anti-abuse rules from ACCOUNT_TYPES.md §4.3.
7b. QIEDEX (QIE_ECOSYSTEM.md §4): build packages/core/src/dex/qiedex.ts here (typed client for https://api.dex.qie.digital: /quote, /swap, /tokens, /tokens/verified, /health; zod-validated; 30 s cache for token data; respect the published rate limits; read /openapi.json first and show me anything that differs from QIE_ECOSYSTEM.md). Build the Swap screen (/home/swap, QIE ↔ QUSDC: /quote then /swap, the user signs the returned unsigned transactions) with the price-impact guard (block above 3%) and a clear message about the per-swap limit (about $130–140 right now because liquidity is thin; the real limit is what /quote reports at 3% impact) that suggests a smaller amount. Add "Top up network fees" (swap a little QUSDC → QIE) and the bridge guide "Add dollars" (QIE_ECOSYSTEM.md §7; confirm the exact user path with me first, never automate bridging).
8. Tests: handle rules, transfer service, gas-drip limits (cap, one per user, off switch), a mocked QIEDEX API (msw or nock) for quote/swap, the price-impact guard, and a chain E2E: user A sends 5.00 to @userB → COMPLETED (after M6 is in place, mark it pending until then).

Acceptance: the M5b criteria in IMPLEMENTATION_ROADMAP.md. Screenshot /home at 390px wide into docs/screenshots/m5b/. Stop and report.
```

---

## Prompt 7: M6 Indexer, reconciler and jobs (first full end-to-end)

```
Implement Milestone M6 following docs/SYSTEM_ARCHITECTURE.md §6, docs/PAYMENT_ENGINE.md §3 and §7, and docs/BLOCKCHAIN_ARCHITECTURE.md §8.
SCOPE: docs/HACKATHON_SCOPE.md applies (no UI in this milestone; the gas-drip job is after hackathon).

1. apps/worker: pg-boss setup; the indexer loop with ChainCursor, CONFIRMATIONS, range halving on RPC errors, exponential backoff, RPC rotation; event decoding for PaymentSettled, PayoutSettled and BatchSettled; ChainEvent upsert; call core.payments.applyChainEvent inside the same DB transaction as the cursor advance.
2. applyChainEvent: matching (§3.3), the state transition to SETTLED_ON_CHAIN then COMPLETED for wallet delivery, ledger posting, parent updates (§3.4), outbox notification jobs. Unknown refs are stored with error='unknown_ref', not thrown.
3. Jobs: reconcile-payment, expire-intents, expire-links, invoice-overdue (logic only; invoices come in M7), idempotency-gc. Use singletonKey for per-entity jobs.
4. Health metrics written to a small table or memory endpoint consumed later by /admin/health: lastBlock, head, lag, lastTickAt.
5. pnpm dev runs web + worker together.
6. Scripted E2E test (Vitest, tests/e2e-chain/): start the Hardhat node, deploy, seed, run the worker in-process, then use viem with Hardhat test accounts to: (a) execute a payout → COMPLETED within 10s; (b) kill/restart the worker mid-stream → no missed events; (c) replay a block range → no duplicate ledger transactions; (d) a reverted tx reported via /submitted ends FAILED via the reconciler; (e) a pay() with the right ref but wrong amount (smaller AND larger) → UNDER_REVIEW; (f) a matching event arriving after the payment was EXPIRED or FAILED → UNDER_REVIEW with failureCode 'late_settlement' and no ledger posting. Run the local Hardhat node with interval mining (~1 s) and CONFIRMATIONS=3 so the code path matches production.

Acceptance: all five E2E scenarios pass (paste the output). Manually, my M5 payout now reaches COMPLETED in the UI. Stop and report.
```

---

## Prompt 8: M7 Invoices

```
Implement Milestone M7 following docs/API_SPECIFICATION.md §5 and §10, docs/PAYMENT_ENGINE.md §1.2, §3.4 and §4.1, and the Invoices / Create invoice / Invoice details / Public invoice rows of DESIGN_SYSTEM.md §5.
SCOPE: docs/HACKATHON_SCOPE.md wins. Pages: /app/invoices, /app/invoices/new and public /i/[publicId]. Customers are created INLINE in the invoice form (no Customers page). The invoice details and edit pages are after hackathon: show the public link, status and payments in a drawer or panel on the list instead.

1. Customers service + endpoints + inline creation inside the invoice editor.
2. Invoices: create/edit (DRAFT only)/send/cancel/duplicate, per-org numbering (INV-0001, using an atomic increment on Organization.nextInvoiceNumber), server-side totals, ledger posting on send and cancel.
3. InvoiceEditor with live InvoicePaper preview; invoices list with summary strip and tabs; invoice details with public link (copy, QR, share), timeline and payments.
4. PDF generation with @react-pdf/renderer that mirrors InvoicePaper (shared layout constants).
5. Public /i/[publicId]: org-branded, mobile-first, CheckoutCard using lib/wallet/tx.ts with the pay() function; intent endpoint per PAYMENT_ENGINE §4.1 (reuse a 30-min intent, rate limits); public submitted + status polling; the first non-member view sets VIEWED. A help popover covers how to get QUSDC and QIE.
6. Overdue job now active. Invoice-sent email to the customer (template now; full notifications in M11).
7. Tests: totals rounding cases, numbering under concurrency, status transitions, the public endpoints' rate limits and validation, and an E2E chain test: create → send → view → pay the full outstanding amount → PAID with the ledger posted (cash basis: sending posts nothing); plus an on-chain payment of a smaller amount → UNDER_REVIEW. There is NO partial-payment flow in H0: the intent endpoint takes no amount and the UI has no amount field; PARTIALLY_PAID stays in the schema for H1 and is never set.

Stop and report with real output.
```

---

## Prompt 9: M8 Payment links and receipts

```
Implement Milestone M8 following docs/API_SPECIFICATION.md §6 and §10 and the Payment links / Public link / Receipt rows of DESIGN_SYSTEM.md §5.
SCOPE: docs/HACKATHON_SCOPE.md wins. Pages: /app/links (list AND create on the same page, no /app/links/new or /app/links/[id] pages), public /p/[slug] and /r/[paymentId].

1. Links: create (single card form with live checkout preview), list, details, update (amount immutable after the first payment), disable, QR (SVG), "create link from invoice".
2. Public /p/[slug] checkout reusing CheckoutCard; single-use vs reusable behaviour; expiry enforced at intent creation and by the expire-links job.
3. Receipts: public /r/[paymentId] (COMPLETED only) and receipt PDF; "Verified on QIE" stamp linking to the explorer tx.
4. Tests + E2E chain test: single-use link paid once → PAID and a second intent is rejected; reusable link accepts two payments; expired link rejects intent creation.

Stop and report.
```

---

## Prompt 9b: M8b QIE ecosystem (Pay with QIE + trust)

```
Implement Milestone M8b following docs/QIE_ECOSYSTEM.md §4 and §5 and CLAUDE.md.
SCOPE: docs/HACKATHON_SCOPE.md wins (Pay with QIE at checkout and the QIE ID adapter with @handle fallback are IN scope). M5b is a STRETCH milestone and is not built yet, so build packages/core/src/dex/qiedex.ts here (the client description is in Prompt 6b point 7b) instead of reusing it.
1. Build (or, if M5b already exists, reuse) the QIEDEX client (packages/core/src/dex/qiedex.ts); extend it if needed. If /openapi.json differs from QIE_ECOSYSTEM.md, show me.
2. Checkout: when the payer's QUSDC is insufficient but QIE is sufficient, offer "Pay with QIE": show the swap quote, price impact and minimum received; block above 3% impact and say clearly that Pay with QIE works only up to about $130–140 right now because QIE liquidity is limited, suggesting payment in QUSDC for larger amounts (the real limit is what /quote reports at 3% impact); step 1 = sign the unsigned approval (if any) + swap tx from /swap; step 2 = the normal pay() flow. The merchant must receive exactly the invoice amount in QUSDC.
3. Verified-token guard: refuse any token not on /tokens/verified or not matching the QUSDC address.
4. QIE ID / QIE Pass adapter from §5: if I have provided real API details in PROGRESS_LOG, implement them; otherwise implement the adapter returning null/'unknown', and the UI must show NO badges.
5. Tests: a mocked QIEDEX API (msw or nock) for quote/swap; a chain E2E on local Hardhat with a mock DEX pair; the price-impact guard; the badge-hidden-when-unknown rule.
Stop and report.
```

---

## Prompt 10: M9 Batch payouts

```
Implement Milestone M9 following docs/API_SPECIFICATION.md §8, docs/PAYMENT_ENGINE.md §3.3 (BatchSettled) and the Batches row of DESIGN_SYSTEM.md §5.
SCOPE: docs/HACKATHON_SCOPE.md wins. ONE flow on /app/batches (upload, validate, review, sign, per-line status) and nothing else: no /app/batches/new, no batch details page. The approval state in point 2 is after hackathon (approvals UI).

1. CSV template download; validate endpoint (no persistence; ≤1 MB, ≤200 rows; the row error codes from the API spec; matches existing recipients by wallet); create endpoint (re-validates server-side, creates Batch + BATCH_PAYOUT line payments, auto-creates unknown recipients flagged createdFromBatch).
2. UI: dropzone → validation table with an error banner and "show only errors" toggle → summary with FeeBreakdown → approval state if over threshold → sign flow (approve exact total+fee → batchPayout) → live per-line status table.
3. tx-params endpoint; submitted endpoint; indexer handling so each line completes from its own PayoutSettled event and the batch completes on BatchSettled.
4. Report CSV with per-line status and tx hash (CSV-injection safe).
5. Tests + E2E chain test: 25 rows with 3 invalid → errors; fixed → one tx → 25 COMPLETED; a 200-row batch succeeds on the Hardhat node (record gas).

Stop and report.
```

---

## Prompt 11: M10 Dashboard and payments (hackathon: Treasury and Reports are after hackathon)

```
Implement Milestone M10 following docs/API_SPECIFICATION.md §7 and §9 and the Overview / Payments / Treasury / Reports rows of DESIGN_SYSTEM.md §5.
SCOPE: docs/HACKATHON_SCOPE.md wins. Build /app (balances + recent payments) and /app/payments (tabs, filters, search, detail drawer, CSV export), plus the QIE Oracle network-fee estimate (point 5). Skip point 3 (Treasury page) and point 4 (Reports page): after hackathon. Show wallet balances on the dashboard instead.

1. /dashboard/summary with range support; Overview page per the layout spec, including the new-org checklist state.
2. Unified /app/payments with tabs, filters, search (name, ref, tx hash), a detail Sheet, and streamed CSV export.
3. Treasury: wallet balances (server reads chain, 15s cache), deposit QR + address + network warning, "Get QUSDC" (QIEDEX link) and "Get QIE for network fees" help, a fiat section with "Coming soon" and NO numbers.
4. Reports: range picker, totals, monthly chart, top customers/recipients, export.
5. QIE Oracle integration is REQUIRED (the judges list Oracles; QIE_ECOSYSTEM.md §6, BLOCKCHAIN_ARCHITECTURE §7). First read the oracle "Smart Contract Integration" docs and call the feed at 0x3Bc617cF3A4Bb77003e4c556B87b13D556903D17 on mainnet (read-only) to confirm the interface, decimals() and freshness, and show me the result. Then use it ONLY for the network-fee USD estimate (never payment amounts), cross-checked against the QIEDEX /tokens price. Only the USD estimate is hidden at runtime, when the feed is stale (> 1 h), reverts, or differs from QIEDEX by more than 5%. If the interface cannot be confirmed, stop and ask me; do not skip the integration.
6. Tests: summary numbers equal hand-computed sums over seeded data; CSV injection test; empty states.

Stop and report.
```

---

## Prompt 12: M11 Notifications

> **AFTER HACKATHON (HACKATHON_SCOPE.md §5): do not build for the hackathon.** The spec is kept as is. Transactional emails the CORE flows need (verify email, reset password, invoice sent, receipt) are built inside the milestone that needs them.

```
Implement Milestone M11 following PRODUCT_REQUIREMENTS.md §7 (module 10) and PAYMENT_ENGINE.md §7.

1. Notification service: create in-app records + send email via outbox jobs, idempotent per (event, user).
2. Email templates for every event listed in module 10, styled consistently, with plain-text fallbacks.
3. Bell dropdown (unread count, last 10) + /app/notifications page (grouped by day, filters, mark all read). Polling every 15s; SSE optional.
4. Recipients get payout receipt emails (no account needed); invoice payers get payment confirmations.
5. Tests: each event produces exactly one notification and one email even when the job is retried.

Stop and report.
```

---

## Prompt 13: M12 Team, approvals, 2FA, security settings

> **AFTER HACKATHON (HACKATHON_SCOPE.md §5): do not build for the hackathon.** Spec kept as is (Team/roles/approvals UI, 2FA, Settings).

```
Implement Milestone M12 following docs/SECURITY_AND_COMPLIANCE.md §3–4, docs/API_SPECIFICATION.md §3 (team/invitations) and §7–8 (approve/reject), and the Team / Settings / Security rows of DESIGN_SYSTEM.md §5.

1. Invitations (hashed tokens, 7-day expiry, email must match), roles, member management (can't remove or demote the last OWNER; ADMIN can't modify OWNERs).
2. Enforce the full permission matrix in every route; write a matrix test (every role × every permission × a representative endpoint).
3. Approval policy: threshold + "require 2FA for all members"; approve/reject for payouts and batches with requester ≠ approver; payouts to wallets changed in the last 24h force approval; single-member orgs show the note from SECURITY §3.
4. 2FA (Better Auth plugin): setup with QR, verify, backup codes, challenge page, disable with step-up. Step-up re-auth for the sensitive actions in SECURITY §4.
5. Security settings: change password, sessions list with revoke.
6. Activity log page (audit:read).

Stop and report.
```

---

## Prompt 13b: M12b Global accounts

> **AFTER HACKATHON (HACKATHON_SCOPE.md §5): do not build for the hackathon.** Spec kept as is. The UI shows Global as "coming soon" only.

```
Implement Milestone M12b following docs/ACCOUNT_TYPES.md §5–7 and CLAUDE.md.

1. Group (parent org, accountType GLOBAL) + entities (child orgs, max 10), each with legal name, country, invoice prefix, wallets, members, approval policy.
2. GROUP_ADMIN role: create entities, view all, act in any entity. Entity members are isolated to their entity (tenant tests required).
3. Entity switcher in the top bar: "All entities" (consolidated, read-only) or one entity (full actions).
4. Consolidated dashboard, transactions (Entity column), reports grouped by entity/country, CSV export.
5. Internal transfers between entities of the same group (INTERNAL_TRANSFER kind, ledger-tagged, excluded from external revenue).
6. "Upgrade to Global" from a Business account converts it into the group's first entity, keeping its history.

Acceptance: the M12b criteria in IMPLEMENTATION_ROADMAP.md. Stop and report.
```

---

## Prompt 14: M13 Admin console

> **AFTER HACKATHON (HACKATHON_SCOPE.md §5): do not build for the hackathon.** Spec kept as is. (Until then the founder resolves UNDER_REVIEW payments through a documented script or SQL, recorded in the audit log.)

```
Implement Milestone M13 following docs/API_SPECIFICATION.md §11 and the Admin rows of DESIGN_SYSTEM.md §4–5.

1. /admin shell (separate layout, an "ADMIN" chip), accessible only to PLATFORM_ADMIN with 2FA; everyone else gets a 404 (not 403).
2. Overview, orgs list/detail with suspend/unsuspend (reason required), users, payments with filters, failed + under-review queue with the audited resolve action (PAYMENT_ENGINE.md §3.5: `accept_as_settled` → SETTLED_ON_CHAIN → COMPLETED with the ledger posted from the on-chain values, or `mark_failed` → FAILED; a written reason is REQUIRED and stored in the AuditLog), audit viewer, providers page (onchain_wallet status + RPC health), health page (DB, each RPC latency/head, indexer lag, queue depth), compliance placeholder.
3. Suspended orgs: public checkout shows "This merchant is not accepting payments right now"; new intents are blocked; existing on-chain settlements are still indexed.
4. Every admin mutation writes an AuditLog. Tests for the access control and audit writes, resolving without a reason being rejected, and accept_as_settled posting a balanced ledger transaction.

Stop and report.
```

---

## Prompt 15: M14 Hardening (hackathon: M14-lite)

```
Implement Milestone M14: hardening. Use docs/SECURITY_AND_COMPLIANCE.md §6 as a checklist and report each item with evidence.
SCOPE: docs/HACKATHON_SCOPE.md wins. Do M14-LITE: Playwright demo journeys for the CORE pages (register → connect wallet → invoice → pay → receipt; single payout; payment link; batch), axe on the CORE pages, and the security checklist items that apply to what is built. Skip checklist items about features that are after hackathon (2FA, admin, team); list them as "not applicable, after hackathon".

1. Playwright E2E suite (against the local Hardhat node, with a test wallet injected via a mock EIP-1193 provider that signs with Hardhat account keys, used ONLY in test builds) covering journeys J1–J4 from PRODUCT_REQUIREMENTS.md §8, plus signup/onboarding. Run in CI.
2. axe accessibility checks on landing, login, dashboard, send payment, public invoice, public link. Fix serious/critical issues.
3. Performance: public checkout JS budget < 150 KB before wallet connect (dynamically import wagmi/viem on "Pay" click). Report bundle sizes.
4. Sentry on web + worker (no PII; scrub emails and tokens).
5. Security: CSP finalized, gitleaks in CI, pnpm audit clean (or justified), the CSV injection test, the cross-tenant test sweep, rate limits verified.
6. Error copy review: list every user-facing error message in one table for my review.
7. A grep-based CI check that no file outside payments/state-machine.ts updates Payment.status.

Stop and report. Mark any unmet item clearly.
```

---

## Prompt 16: M15 Mainnet launch preparation

```
Prepare Milestone M15: mainnet launch. Do NOT deploy or move funds yourself; produce scripts and checklists, and I will run them.
SCOPE: docs/HACKATHON_SCOPE.md applies. The production domain is undecided: document APP_URL as a required production variable and use no hard-coded domain. The README states only what is built (Business and Individual basics); built-in wallet and Global accounts are "coming soon".

1. Run scripts/verify-token.ts against the QUSDC address in docs/BLOCKCHAIN_ARCHITECTURE.md §2 on mainnet (read-only) and show me the output. If anything doesn't match (symbol, 6 decimals, supply), STOP and tell me.
2. Write docs/LAUNCH_CHECKLIST.md: owner wallet setup (separate, ideally hardware), deployer key handling, deploy command for qieMainnet with SETTLEMENT_TOKEN set, acceptOwnership step, verification steps (both methods), addresses.ts regeneration, production env vars on Vercel (web) and the worker host, DB migration, CONFIRMATIONS choice, a smoke-test plan (one invoice, one link, one payout, one 3-line batch with small real amounts), rollback/pause procedure.
3. Production config review: list every env var and where it must be set; confirm no secret is exposed to the client.
3b. Demo for judges (no testnet, no fake demo build): document in docs/LAUNCH_CHECKLIST.md how I create the demo business account and fund a demo payer wallet myself, and add to the README a "Try it live" section for a $0.10 real test invoice (I will paste the demo details and invoice link). Do not fabricate demo accounts, addresses or links.
4. Update README.md: what Tidewire is, architecture diagram, QIE components used (Mainnet, QUSDC, QIE Wallet, Oracle if done, QIEDEX link), how to run locally, test commands, contract addresses + explorer links (placeholders until I deploy), license credits.
5. Write docs/DEMO_SCRIPT.md: a 4-minute demo following J1 → J2 → J3, with what to say at each step and which tx hashes to show.

After I deploy and run the smoke tests, I'll paste the addresses and tx hashes; then update README, addresses.ts and PROGRESS_LOG.
```

---

## Reusable prompts

### Review a milestone (paste after any report)
```
Before I commit, review your own Milestone Mx work as a strict senior reviewer:
1. Re-run typecheck, lint, all tests, and the milestone acceptance steps. Show real output.
2. Check every CLAUDE.md non-negotiable rule against the diff (git diff main...HEAD). List violations.
3. Look for: money as number, missing authz, missing forOrg, status updates outside the state machine, unhandled promise rejections, missing loading/empty/error states, inaccessible controls, and hard-coded addresses.
4. Fix what you find, then give me a corrected report.
```

### When something breaks
```
This is failing: <paste error / describe behaviour / steps to reproduce>.
1. Reproduce it with a failing test first.
2. Explain the root cause in 3–5 sentences (not the symptom).
3. Propose the fix and any spec change it implies. If it touches money, the state machine, contracts or security, wait for my approval before editing.
4. Apply the fix, show the test going from red to green, and run the full suite.
```

### When the UI reference arrives
```
Here is the UI reference: <attach images / link>.
1. Analyse it: layout, sidebar, header, typography, colors, radius, spacing, cards, tables, forms, buttons, modals, charts, responsive behaviour.
2. Propose changes to apps/web/app/tokens.css only (and font choices) to match it, as a before/after table.
3. List any component-structure changes the reference needs (should be few). Wait for my approval before editing.
```

### Starting a fresh session mid-project
```
Read CLAUDE.md, docs/IMPLEMENTATION_ROADMAP.md and the last 3 entries of docs/PROGRESS_LOG.md. Summarise where we are, what's next, and any open TODO(founder) items. Don't write code until I confirm.
```