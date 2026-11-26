# Tidewire: Security & Compliance

> This is a financial product. Security requirements are acceptance criteria, not suggestions. **I am not a lawyer; this document is engineering guidance, and anything marked "legal" must be confirmed by qualified counsel in each country you operate in.**

---

## 1. Prototype vs. licensed service (the honest line)

| Tidewire H0 **is** | Tidewire H0 **is not** |
|---|---|
| Non-custodial software that prepares invoices, links and payment instructions, which users sign in their own wallets | A bank, money transmitter, e-money issuer, or exchange |
| A record-keeping and reconciliation tool | A holder of customer funds (the router keeps no balance) |
| | A fiat on/off-ramp (no fiat moves through Tidewire in H0) |

**Legal actions before H2 (fiat):** entity incorporation, counsel opinion on the non-custodial model in each launch country, partnership only with **licensed** providers (they carry KYC/AML/sanctions obligations for fiat legs), terms of service + privacy policy reviewed by counsel, data protection registration where required (e.g. Nigeria's NDPA).

The UI must never claim Tidewire is licensed, insured, or that funds are protected.

---

## 2. Threat model (top risks → controls)

| # | Threat | Control |
|---|---|---|
| T1 | Account takeover → attacker changes recipient wallet → payouts stolen | 2FA (TOTP), required for OWNER/ADMIN when org `require2fa`; changing a recipient wallet resets verification, emails all admins, and payouts to wallets changed in the last 24h require approval |
| T2 | Fake payment status (client lies "paid") | Status only from the indexer; `/submitted` → SETTLING at most |
| T3 | Replay or double execution | Contract key-based replay protection; unique refs; idempotency keys; ledger idempotency |
| T4 | Malicious invoice link (phishing lookalike) | Checkout shows the merchant's org name + verified receiving wallet; payment targets come **only** from server intent responses; wallet prompt shows the router address, which is listed on `/legal/contracts` |
| T5 | Smart contract bug | Small non-upgradeable contract, OZ libs, 100% coverage, randomized tests, pause, no stored funds, external review before scaling volume |
| T6 | Admin key compromise | Router owner = separate hardware wallet; deployer key drained after deploy; fee cap is a constant so even the owner can't exceed 1% |
| T7 | Cross-tenant data leak | `forOrg()` tenant extension; authz on every handler; tests that try to read another org's resources by ID → 404 |
| T8 | Credential stuffing / brute force | Rate limits; generic login errors; password ≥ 10 chars, checked against a common-password list; lockout backoff |
| T9 | XSS / CSRF | React escaping, strict CSP, no `dangerouslySetInnerHTML`; SameSite=Lax cookies + Origin check on mutations |
| T10 | SSRF / injection | No user-supplied URLs fetched server-side; Prisma parameterization; zod validation everywhere |
| T11 | Secrets leak | Env validated at boot; no secrets in `NEXT_PUBLIC_*`; gitleaks in CI; `.env*` in `.gitignore` |
| T12 | CSV injection in exports | Prefix cells starting with `= + - @ \t \r` with `'` |
| T14 | Gas-faucet drain (bots farming free QIE), and the gas-drip key as the one server-side key (**documented, founder-approved exception**, ADR-005) | One drip per verified email, device + IP limits; the per-drip amount and a **hard daily cap are constants in code** (not config); the key holds **only QIE** (never QUSDC or user funds), lives only in the worker's runtime secret store (never the web app, DB, `NEXT_PUBLIC_*` or git), and is topped up manually; an incident switch disables the job; the worker alerts when the faucet balance is low or the daily cap is hit. Worst case = the QIE in that wallet. |
| T16 | Dev-only test wallet enabled in production | `DEV_TEST_WALLET_ENABLED` must fail the boot when `true` with `NODE_ENV=production` or chain 1990; the test-wallet code is excluded from production bundles; a CI test asserts both |
| T17 | Wallet-login replay or phishing | SIWE-style message with domain, chain 1990, statement and a single-use 10-min nonce; signature verified server-side; the session is created only for a wallet already linked and verified on a user |
| T15 | Embedded-wallet provider compromise or outage | Non-custodial provider only (documented key model), key export available to users, connect-own-wallet fallback, provider status shown in /admin/providers |
| T13 | Sanctioned addresses | H0: screen recipient and payer addresses against a sanctions/risk API **if** a free or affordable provider is chosen (founder decision); otherwise document the gap. H1: mandatory via provider |

---

## 3. Roles & permissions

| Permission | OWNER | ADMIN | FINANCE | VIEWER | GROUP_ADMIN |
|---|:-:|:-:|:-:|:-:|:-:|
| org:read | ✓ | ✓ | ✓ | ✓ | ✓ (every entity) |
| org:update | ✓ | ✓ | | | ✓ |
| team:read | ✓ | ✓ | ✓ | ✓ | ✓ |
| team:manage | ✓ | ✓ (can't touch OWNERs) | | | ✓ (can't touch an entity's OWNERs) |
| wallets:manage | ✓ | ✓ | | | ✓ |
| recipients:read | ✓ | ✓ | ✓ | ✓ | ✓ |
| recipients:manage | ✓ | ✓ | ✓ | | ✓ |
| invoices:read / links:read | ✓ | ✓ | ✓ | ✓ | ✓ |
| invoices:manage / links:manage | ✓ | ✓ | ✓ | | ✓ |
| payments:read | ✓ | ✓ | ✓ | ✓ | ✓ |
| payouts:create | ✓ | ✓ | ✓ | | ✓ |
| payouts:approve | ✓ | ✓ | | | ✓ (still never the requester) |
| reports:read / reports:export | ✓ | ✓ | ✓ | read only | ✓ (consolidated across entities) |
| audit:read | ✓ | ✓ | | | ✓ |
| group:manage (create entities, internal transfers, upgrade to Global, entity switcher "All entities") | | | | | ✓ |

`GROUP_ADMIN` is a role on the **parent** (GLOBAL) organization and applies to every entity of that group; entity members stay isolated to their own entity. Entity-level roles are still OWNER/ADMIN/FINANCE/VIEWER. Implemented as a static map in `packages/core/src/authz/permissions.ts`; tested exhaustively (every role × every permission, plus the cross-entity isolation test). `PLATFORM_ADMIN` is separate and only grants `/admin`.

**Approval rules:** payouts and batches with `amount ≥ org.approvalThresholdUnits` need approval by an OWNER/ADMIN who is **not** the requester. Single-member orgs: the threshold has no effect (with a UI note), because a self-approval is meaningless.

---

## 4. Authentication & sessions

- Better Auth email+password; hashing by the library (scrypt/argon2). Email verification required before creating payments or invoices.
- Sessions: HttpOnly, Secure, SameSite=Lax, 7-day rolling, revocable from Security settings. Rotate the session on login and on privilege change.
- 2FA: TOTP + 10 one-time backup codes. Step-up re-auth (password or TOTP within the last 10 min) is required to: change wallets, change recipient wallets, change roles, disable 2FA, change the approval policy.
- Security notifications (email + in-app): new login from a new device, password changed, 2FA enabled/disabled, wallet added/changed, recipient wallet changed, member role changed.
- Login errors never reveal whether an email exists.
- **Wallet login ("Continue with QIE Wallet"):** a real login method alongside email + password (ACCOUNT_TYPES §2). Rate-limited like other auth routes (10/min per IP); it does not bypass email verification before payments, 2FA requirements, or step-up re-auth.

**As built in M3** (what the code actually does, each point has a test):
- **Wallet signing requests.** The server stores the challenge and rebuilds the exact EIP-4361 text when the signature arrives; the client never supplies the text. Nonce: 16 random bytes, single use, 10 minutes, burned **before** the signature is checked. A login challenge is not tied to an organization; a link challenge names the organization and is only redeemable by the user and organization it was issued to. Every failure is the same `invalid_challenge` 401. A wallet that is linked to **two different users** cannot log in (ambiguous), and a wallet of a user whose email is unverified is refused.
- **Opening the session.** The route verifies the signature, then calls a **server-only** Better Auth endpoint (`metadata.SERVER_ONLY`, skipped by Better Auth's HTTP router), so nothing can ask Better Auth for a session for an arbitrary user over HTTP. A test asserts the HTTP route does not exist.
- **Sessions are read from the database on every API call** (`disableCookieCache`). Better Auth's signed cookie cache (5 minutes) is used only by the middleware's optimistic redirect; with it, a signed-out or revoked session would have kept working for up to 5 minutes (a test caught exactly that).
- **Registration** is `POST /api/v1/signup`; Better Auth's own `sign-up/email` route is closed. The response never reveals whether an email already has an account; login errors are generic; asking for a password reset for an unknown email looks the same and sends nothing.
- **Password policy** (`passwordProblem`): at least 10 characters, at most 128, not on a **short built-in list** of common passwords (about 60 entries, not a breach database: a haveibeenpwned check would need an external call and can be added later), not one repeated character, and not containing the person's name or email. It is enforced on signup, reset, change and set, including direct calls to Better Auth (hook), and shown live on the forms.
- **CSRF**: SameSite=Lax cookies plus an Origin check on every mutating `/api/v1` call (a foreign `Origin`, or `Sec-Fetch-Site: cross-site`, is 403). Open redirects through `?next=` are impossible (`safeNext`).
- **Headers** (middleware): nonce-based CSP with `strict-dynamic` and no `unsafe-inline`/`unsafe-eval` in production, `frame-ancestors 'none'`, `object-src 'none'`, HSTS (production only), `nosniff`, `Referrer-Policy`, `Permissions-Policy` (camera arrives with QR scanning in M5b). `connect-src` is `'self'` plus `https://*.qie.digital` (and the local RPC only on the local chain).
- **No secrets in the browser bundle**: `pnpm check:bundle` scans the built client JS for server variable names, the values of the secrets in `.env`, connection strings, the Prisma client, the test-wallet flag and the Hardhat test key (it runs in CI after the build; a planted canary of each kind makes it fail). The only allowance is Better Auth's own lazy env accessor in its client code, matched by its exact shape.
- **Embedded wallet key model: NOT YET DOCUMENTED, because no provider is integrated.** `docs/EMBEDDED_WALLET_RESEARCH.md` holds the research and the recommendation, waiting for the founder's approval. ACCOUNT_TYPES §4.1 requires this section to describe the chosen provider's key model before launch.

## 5. Data protection

- Minimise PII: name, email, optional country/address/tax ID for invoice customers. No government IDs in H0.
- Encrypt at rest: managed Postgres encryption; additionally encrypt `Customer.taxId` and `addressLine` with AES-256-GCM using `DATA_ENCRYPTION_KEY` (32 bytes, from a secret manager) via `packages/core/src/crypto/fields.ts`.
- Bank details (H2) are **never** stored by Tidewire. They're tokenised with the provider; we store the token plus the last 4 digits.
- Logs: never log full emails in payment logs, signatures, session tokens, or request bodies of auth routes. Pino redaction paths configured.
- Retention: audit logs and ledger forever (append-only); notifications 1 year; idempotency keys 7 days.
- User data export + account deletion request flow (H1); deletion anonymises PII but keeps ledger and audit integrity.

## 6. Application security checklist (CI or review gate per milestone)

- [ ] zod validation on every route input (including query params)
- [ ] authz on every route, with a test for VIEWER denial on mutations
- [ ] tenant isolation test per resource
- [ ] rate limits on auth, public, and intent routes
- [ ] security headers: CSP (`default-src 'self'; connect-src 'self' https://*.qie.digital ...; frame-ancestors 'none'`), HSTS, nosniff, Referrer-Policy, Permissions-Policy
- [ ] no secrets in the client bundle (`next build` + grep for env names)
- [ ] `pnpm audit --prod` with no high/critical issues
- [ ] gitleaks clean
- [ ] webhook signature verification tested with a bad signature → 401
- [ ] CSV export injection test
- [ ] `DEV_TEST_WALLET_ENABLED=true` with `NODE_ENV=production` (or chain 1990) fails the boot; the test wallet is absent from the production bundle
- [ ] the gas-drip key exists only in the worker environment (grep the web build and env schema); per-drip amount and daily cap are code constants with tests

## 7. Smart contract security

See BLOCKCHAIN_ARCHITECTURE.md §4–5. Before mainnet volume exceeds a level the founder sets (suggested: $10k cumulative), get an independent review (a community auditor or QIE ecosystem security contacts) and publish the report.

## 8. Incident runbook

1. **Detect:** Sentry alert, indexer lag > 50 blocks, UNDER_REVIEW spike, user report.
2. **Contain:** if funds are at risk → owner `pause()` on the router; set `MAINTENANCE_MODE=true` (the app disables new intents and shows a banner). Suspend affected orgs through admin (audited). If the gas-drip job is being abused, switch it off and let the faucet wallet's QIE run down; its worst case is the QIE it holds.
3. **Investigate:** export audit logs, chain events, and Sentry traces; preserve evidence.
4. **Communicate:** email affected users within 24h with facts, not speculation.
5. **Recover:** fix, redeploy, unpause; write a post-mortem in `docs/incidents/YYYY-MM-DD.md`.

## 9. Compliance roadmap (H1/H2)

| Control | H0 | H1 | H2 |
|---|---|---|---|
| KYB (business verification) | none (disclosed) | provider-based KYB for orgs over a volume threshold | required for all fiat users |
| KYC on individuals | none | for org owners via provider | per provider requirements |
| Sanctions / wallet risk screening | optional (founder decision) | required for all counterparties | required |
| Transaction monitoring | admin dashboards + thresholds | rules engine (velocity, amounts) | provider + internal |
| Travel rule | n/a | assess with counsel | per jurisdiction |
| Licensing | none (non-custodial software; confirm with counsel) | counsel opinion per market | licensed partner(s) |

Provider choices for KYB, screening, and off-ramp must be researched per target country at the time of integration, and their **actual** supported countries, currencies and licences confirmed in writing. Do not assume coverage.