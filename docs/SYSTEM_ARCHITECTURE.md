# Tidewire: System Architecture

> v1.0. Architecture Decision Records (ADRs) are at the bottom. Any change to an ADR must be logged in `docs/PROGRESS_LOG.md`.

---

## 1. Shape of the system

A **modular monolith** with one deployable web app and one background worker that share a Postgres database and a TypeScript domain package.

```
┌───────────────────────────── Browser ─────────────────────────────┐
│  Next.js app (business UI, public checkout, admin)                 │
│  QIE Wallet via EIP-1193 (window.qie / EIP-6963 me.qiewallet)      │
│  User signs txs locally. No keys ever leave the wallet.            │
└───────────────┬───────────────────────────────┬───────────────────┘
                │ HTTPS (session cookie)        │ JSON-RPC (reads, tx broadcast by wallet)
                ▼                               ▼
┌──────────────────────────────┐      ┌──────────────────────────────┐
│ apps/web (Next.js 15)        │      │ QIE Mainnet (chain 1990)     │
│  - Route handlers /api/v1/*  │      │  TidewireRouter.sol         │
│  - Server components         │      │  QUSDC (ERC-20, 6 dp)        │
│  - Auth (Better Auth)        │      │  QIE Oracle (QIE/USD)        │
│  - Calls packages/core       │      └───────────────┬──────────────┘
└───────────────┬──────────────┘                      │ eth_getLogs / eth_getTransactionReceipt
                │                                      ▼
                │                     ┌──────────────────────────────┐
                │                     │ apps/worker (Node, tsx)      │
                │                     │  - Chain indexer (cursor)    │
                │                     │  - Job runner (pg-boss)      │
                │                     │  - Emails, expiry sweeps     │
                │                     └───────────────┬──────────────┘
                ▼                                      ▼
        ┌──────────────────────────────────────────────────────┐
        │ PostgreSQL 16 (Neon or Supabase)                     │
        │ Prisma schema · ledger · audit log · pg-boss queues  │
        └──────────────────────────────────────────────────────┘
```

**Key property:** the web app never decides that a payment succeeded. Only the **worker's indexer**, reading confirmed chain logs, moves a payment to `SETTLED_ON_CHAIN` / `COMPLETED`. The web app may *hint* "transaction submitted" (status `SETTLING`) when the frontend reports a hash, but that hint is re-verified.

---

## 2. Repository layout (pnpm workspaces + Turborepo)

```
tidewire/
├─ apps/
│  ├─ web/                     # Next.js 15 App Router
│  │  ├─ app/
│  │  │  ├─ (marketing)/       # /, /pricing, /about, /contact
│  │  │  ├─ (auth)/            # /login, /register, /verify-email, /forgot-password, /reset-password
│  │  │  ├─ (app)/app/         # authenticated business app (see sitemap)
│  │  │  ├─ (public)/i/[publicId]/   # public invoice + pay
│  │  │  ├─ (public)/p/[slug]/       # public payment link checkout
│  │  │  ├─ (public)/r/[receiptId]/  # public receipt
│  │  │  ├─ admin/             # platform admin (PLATFORM_ADMIN only)
│  │  │  └─ api/v1/            # route handlers (thin → packages/core)
│  │  ├─ components/           # ui/ (primitives), app/ (composed), charts/
│  │  ├─ lib/                  # wallet/, format/, auth client, api client
│  │  └─ middleware.ts         # auth gating, security headers
│  └─ worker/
│     └─ src/
│        ├─ indexer/           # block cursor, log decoder, reconciler
│        ├─ jobs/              # email, invoice-overdue, link-expiry, pdf
│        └─ main.ts
├─ packages/
│  ├─ core/                    # DOMAIN LOGIC. No React, no Next imports.
│  │  ├─ money/                # Money type, bigint math, formatting
│  │  ├─ payments/             # state machine, services
│  │  ├─ invoices/
│  │  ├─ links/
│  │  ├─ recipients/
│  │  ├─ batches/
│  │  ├─ ledger/               # double-entry posting
│  │  ├─ providers/            # PayoutProvider interface + OnChainWalletProvider
│  │  ├─ audit/
│  │  └─ authz/                # permission checks
│  ├─ db/                      # Prisma schema, client, migrations, seed
│  ├─ chain/                   # viem clients, chain defs, ABIs, contract addresses per chain
│  ├─ contracts/               # Hardhat project (Solidity + viem tests)
│  ├─ email/                   # React Email templates
│  └─ config/                  # zod-validated env, eslint, tsconfig bases
├─ docs/                       # these documents + PROGRESS_LOG.md + ADRs
├─ tools/qie-probe/            # standalone QIE feasibility/RPC probe (own package-lock.json)
├─ reference-contracts/        # reference Solidity (copied into packages/contracts in M1)
├─ reference-scripts/          # reference feasibility script + local report
└─ .github/workflows/ci.yml
```

`tools/qie-probe/`, `reference-contracts/` and `reference-scripts/` stay at the repo root and are **excluded from the pnpm workspace, lint and typecheck** (`pnpm-workspace.yaml` negations, ESLint `ignores`, tsconfig `exclude`).

**Dependency rule (enforced by ESLint `import/no-restricted-paths`):**
`apps/* → packages/core → packages/db, packages/chain`. `packages/core` must not import from `apps/*`, `next`, or `react`.

---

## 3. Technology choices

| Concern | Choice | Why |
|---|---|---|
| Web framework | **Next.js 15 (App Router) + React 19 + TypeScript strict** | Brief preference; one deploy for UI + API |
| Styling | **Tailwind CSS v4** + CSS variables from DESIGN_SYSTEM.md | Token-driven theming; swap reference later |
| Components | **shadcn/ui** (Radix primitives), restyled to our tokens | Accessible primitives, code we own |
| Forms/validation | react-hook-form + **zod** (schemas shared with API) | One schema for client + server |
| Data fetching | TanStack Query on client; server components for first paint | Cache + polling for live status |
| Charts | Recharts | Adequate, small |
| Auth | **Better Auth** (email+password, email verification, 2FA plugin). **Not** its organization plugin: `Organization`, `Membership`, `Invitation` and `OrgRole` are **our own tables** (DATABASE_SCHEMA.md; ADR-006). "Continue with QIE Wallet" (SIWE-style signed message) is a real login method implemented by us and linked to the Better Auth user | Sessions in our Postgres, 2FA built in. *Verify plugin and session-creation APIs against the installed version before use.* |
| DB | **PostgreSQL 16, hosted on Neon**: one database for dev, one for tests, one for production. No Docker | Brief preference; serverless-friendly. *In M0 verify whether Prisma migrate and pg-boss need Neon's direct (non-pooled) connection string; if so add the matching env vars.* |
| ORM | **Prisma 6** | Brief preference; `Decimal` + raw SQL escape hatch for ledger checks |
| Jobs | **pg-boss** | Queue in Postgres, no Redis needed for MVP |
| Chain client | **viem 2** (server + client), **wagmi 2** (client wallet state) | QIE Wallet docs list viem/wagmi support; typed ABIs |
| Contracts | **Hardhat 2 + hardhat-viem** (see ADR-003) + OpenZeppelin Contracts 5.1, Solidity 0.8.24, `evmVersion: paris` | Matches QIE's own docs; tests in TypeScript with the same viem used by the app |
| Email | Resend + React Email in production; `EMAIL_TRANSPORT=console` in dev (emails are printed to the terminal; no Mailpit) | Fast to ship |
| PDF | `@react-pdf/renderer` (server-side) | Invoices + receipts |
| Rate limiting | Upstash Ratelimit (Redis REST), or a Postgres token bucket if no Upstash | Login, signup, public endpoints |
| Logging | pino (JSON) | Structured logs |
| Errors | Sentry | Web + worker |
| Hosting | Vercel (web) + Railway/Render/Fly (worker, always-on) | Worker needs a long-running process |
| Runtime | **Node `>=22 <25`** (`engines`); pnpm | Node 22 LTS and 24 are both supported |
| CI | GitHub Actions on a **Node 22 and 24 matrix**: typecheck, lint, unit tests, `hardhat test`, prisma validate. DB tests in CI use a GitHub Actions Postgres service container (so the two matrix jobs never share one Neon database) | |

---

## 4. QIE network configuration (verified 24 Nov 2026 from docs.qie.digital)

Tidewire uses **QIE Mainnet only**. There is no testnet. Local development uses the in-process Hardhat chain (31337).

| | QIE Mainnet (production) | Local Hardhat (development) |
|---|---|---|
| Chain ID | **1990** (`0x7c6`) | **31337** |
| Native symbol | QIEV3 (docs) / QIE (wallets) | ETH (mock) |
| RPC | `https://rpc1mainnet.qie.digital/` … `rpc5mainnet` (5 endpoints) | `http://127.0.0.1:8545` |
| Explorer | `https://mainnet.qie.digital/` | n/a |

Implement as `packages/chain/src/chains.ts` with viem `defineChain` and **fallback transport** over all listed RPCs (docs advise switching RPC if one is offline):

```ts
transport: fallback(RPCS.map((u) => http(u, { timeout: 10_000, retryCount: 2 })), { rank: false })
```

**QIE Wallet integration** (from QIE's wallet integration guide):
- Prefer EIP-6963 discovery matching `info.rdns === 'me.qiewallet'`; `window.qie` is the dedicated provider; `window.ethereum` is a fallback only.
- `wallet_switchEthereumChain` with `0x7c6`; on error `4902` call `wallet_addEthereumChain`.
- Compare chain IDs **numerically** (wallet returns lowercase hex).
- Error `4001` = user rejected. Show "You cancelled the request in your wallet." and do not log it as an error.
- Also allow MetaMask via the injected connector (judges may use it).

---

## 5. Request lifecycle & layering

```
Route handler (apps/web/app/api/v1/.../route.ts)
  1. requestId, rate limit
  2. auth → session → orgId, role
  3. parse body with zod (shared schema)
  4. authz.assert(permission, resource)
  5. idempotency check (mutations)
  6. call packages/core service  ← all business rules live here
  7. map DomainError → HTTP problem+json
```

Services are plain functions taking `(ctx, input)` where `ctx = { db, actor, clock, chain, logger }`. This makes them unit-testable with a fake clock and fake chain.

---

## 6. Chain indexer (worker)

The most important background process. It turns on-chain events into payment state.

1. Table `chain_cursors(chain_id, contract, last_block)`.
2. Loop every `INDEXER_POLL_MS` (default 3000):
   - `head = getBlockNumber()`; `safe = head - CONFIRMATIONS` (default **3**; tune after measuring QIE finality, logged in PROGRESS_LOG).
   - Fetch `getLogs` for `TidewireRouter` from `last_block+1` to `min(safe, last_block+MAX_RANGE)` (MAX_RANGE default 2000; halve on RPC error). **Hard cap: QIE RPCs reject `getLogs` spans over 10,000 blocks** (measured 24 Nov 2026), so `MAX_RANGE` must never exceed 10000.
   - For each log, in a DB transaction: upsert `chain_events` (unique on `tx_hash, log_index`), then call `core.payments.applyChainEvent(event)`, then advance the cursor.
3. `applyChainEvent` is **idempotent** (unique constraint + state-machine guard), so replaying blocks is safe.
4. **Reconciler job** every 5 min: payments in `SETTLING` for > 10 min with a known `txHash` → fetch the receipt directly. If reverted → `FAILED` with reason. If not found after 30 min → `FAILED (tx_not_found)`; the user may retry with a new paymentRef.
5. On startup, `last_block` defaults to the router's deployment block (stored in `packages/chain/addresses.ts`).
6. **Local chain:** `pnpm chain:node` mines every ~1 s (and on every transaction), and the indexer keeps `CONFIRMATIONS=3` locally, so the local code path is identical to production. A local payout reaches COMPLETED in a few seconds; on QIE Mainnet, 3 confirmations at ~3.6 s plus polling is roughly 11–14 s.

---

## 7. Security architecture (summary; details in SECURITY_AND_COMPLIANCE.md)

- **Non-custodial:** the platform holds no user funds and no wallet that can move them. The deployer/admin key for contract admin functions (pause, fee, token allowlist) is held in a hardware wallet or at minimum a separate machine, **never** in the app's env vars. **One documented exception (ADR-005):** the worker-only **gas-drip key**, which holds **only QIE for network fees** (never user funds or QUSDC), has a per-drip amount and a hard daily cap as constants in code, lives only in the worker's runtime secret store (never the web app), and is topped up manually.
- Session cookies: `HttpOnly; Secure; SameSite=Lax`; CSRF via SameSite plus Origin check on mutations.
- Security headers via middleware: strict CSP (allow wallet RPC origins), HSTS, `X-Frame-Options: DENY` (except none needed), `Referrer-Policy: strict-origin-when-cross-origin`.
- All org-scoped queries go through a repository helper that requires `orgId`. A Prisma middleware/extension rejects queries on tenant tables without an `organizationId` filter.

---

## 8. Environments

| Env | Chain | DB | URL |
|---|---|---|---|
| local | Hardhat (31337, mining every ~1 s) + MockUSDC | Hosted Neon **dev** DB (tests use a separate Neon **test** DB) | localhost:3000 |
| production | QIE Mainnet (1990) + real QUSDC | Neon production DB | app domain |

These are the **only two environments**: no testnet, no staging, no Docker, no simulated demo build. Judges and reviewers use the live mainnet app with small real amounts (a founder-created demo business account, a founder-funded demo payer wallet, and a documented $0.10 test invoice). Preview deployments, if any, must never point at the production database or router.

`packages/config/env.ts` validates env with zod at boot; the app refuses to start on missing or invalid vars. `CHAIN_ID` selects the address book.

---

## 9. Provider abstraction (future fiat)

```ts
interface PayoutProvider {
  id: string;                                   // 'onchain_wallet' | 'acme_offramp' ...
  capabilities(): Promise<ProviderCapabilities>; // countries, currencies, methods, limits — fetched/declared, never assumed
  quote(req: QuoteRequest): Promise<Quote>;
  initiate(req: PayoutRequest, idempotencyKey: string): Promise<ProviderPayoutRef>;
  getStatus(ref: ProviderPayoutRef): Promise<ProviderStatus>;
  verifyWebhook(headers: Headers, rawBody: string): WebhookEvent; // throws on bad signature
  refund?(ref: ProviderPayoutRef): Promise<void>;
}
```

H0 ships exactly **one** implementation: `OnChainWalletProvider` (payout = QUSDC transfer to a wallet, confirmed by the indexer). The interface exists so an off-ramp provider can be added in H2 without touching the payment state machine. **No fiat provider is named or stubbed as "live" in H0.**

---

## 10. Architecture Decision Records

**ADR-001: Modular monolith.** One Next.js app + one worker. Microservices add deploy and observability cost we can't afford. Module boundaries live in `packages/core` folders, so extraction later is possible.

**ADR-002: Non-custodial in H0.** Users pay from their own wallets; the router contract forwards funds atomically (payer → merchant, fee → treasury) and **never holds a balance between transactions**. This removes hot-wallet risk and avoids the platform holding customer funds, which in most jurisdictions triggers money-transmission or VASP licensing. *This is a risk reduction, not legal advice; get counsel before H2.*

**ADR-003: Hardhat (not Foundry).** QIE's developer docs document Hardhat deployment (Solidity 0.8.20 example). Hardhat + `@nomicfoundation/hardhat-viem` keeps contracts, tests, deploy scripts and the app in one language with one chain library (viem). Compile with Solidity **0.8.24**, optimizer 200 runs, **`evmVersion: "paris"`** (avoids PUSH0/MCOPY in case QIE's EVM lags upstream forks). The reference `TidewireRouter.sol` has been compiled successfully with this exact configuration. Fuzz-style tests are written as randomized loops in the TS test suite. Verification risk: QIE docs do not document `hardhat verify` against `mainnet.qie.digital`. **Test verification on mainnet in Milestone 1 against the throwaway feasibility test router** (no testnet is used); if the plugin doesn't work, verify manually in the explorer UI with `npx hardhat flatten`.

**ADR-004: QUSDC as the only settlement asset in H0.** Reported by QIE (press release, Jan 2026) as a 1:1 USDC-backed token with **6 decimals** at `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5`. This address is **confirmed on the QIE explorer** (verified source, 6 decimals, 107 holders) **and by the live mainnet probe of 24 Nov 2026** (`docs/feasibility/`: code exists, symbol `QUSDC`, `decimals() == 6`, supply 8,929.09, backed by WUSDC at 100.07%). It is still not on an official QIE docs page, so the launch-day checklist (BLOCKCHAIN_ARCHITECTURE.md §2) stays: re-run the probe, make a test transfer, and get the QIE team to confirm it is canonical. The router uses a **token allowlist**, so the address is set by an admin tx, not hard-coded in Solidity.

**ADR-005: Capped gas-drip key (documented exception to "no server key"), 24 Nov 2026.** Built-in wallets start with 0 QIE and cannot pay network fees, so the worker sends a small QIE amount once per verified user (ACCOUNT_TYPES.md §4.3 option A). Rules: one key, **worker-only**, holding **only QIE** (never QUSDC or user funds); the per-drip amount and the **hard daily cap are constants in code**, not config; topped up manually; one drip per verified user plus device/IP limits; an incident switch disables the job. Never present in the web app's environment, the database or `NEXT_PUBLIC_*`. This is the only server-side key besides the offline deployer/admin key.

**ADR-006: Our own organization tables, not Better Auth's organization plugin, 24 Nov 2026.** `Organization`, `Membership`, `Invitation` and `OrgRole` (including `GROUP_ADMIN`) are defined in DATABASE_SCHEMA.md and owned by us, because the account types, entity hierarchy, approval policy and tenant isolation (`forOrg`) need full control. Better Auth is used only for users, sessions, email verification, password reset and 2FA. Wallet sign-in is custom and links to the Better Auth user.

**ADR-007: Cash-basis ledger, 24 Nov 2026.** Revenue is recognised when a payment **settles on chain**: `org:revenue_collected` is credited on IN settlement for invoices **and** payment links. Sending an invoice posts nothing to the ledger; "outstanding" invoice amounts come from invoice data (`totalUnits − paidUnits`), not the ledger. See PAYMENT_ENGINE.md §5.

**ADR-005: Amounts as bigint base units.** DB columns are `NUMERIC(78,0)` (fits uint256). TypeScript uses `bigint`. Prisma `Decimal` is converted at the repository boundary. Never `Number`.

**ADR-006: Status truth comes from the indexer.** Frontend-reported tx hashes only move a payment to `SETTLING`. See PAYMENT_ENGINE.md.

**ADR-007: Better Auth for identity.** Avoids writing password hashing, verification, sessions, and 2FA ourselves. If any required plugin is missing or unstable when installed, fall back to Auth.js v5 with a credentials provider, argon2id, and our own verification tokens.