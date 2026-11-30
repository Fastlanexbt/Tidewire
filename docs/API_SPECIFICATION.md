# Tidewire: API Specification (v1)

> Next.js route handlers under `apps/web/app/api/v1/**/route.ts`. Handlers are thin: parse with the shared zod schema (`packages/core/src/**/schemas.ts`), authorize, call a core service, map errors.

---

## 1. Conventions

- **Base:** `/api/v1`. JSON only. UTF-8.
- **Auth:** session cookie (Better Auth). Org context from the `x-org-id` header **or** the session's active org; the server verifies membership on every request.
- **Money:** request inputs are decimal strings (`"amount": "1250.50"`); responses include both `"amountUnits": "1250500000"` and `"amountDisplay": "1,250.50"`. Never JSON numbers.
- **IDs:** cuid strings. Public IDs: invoice `publicId` (22 chars), link `slug` (10 chars), receipt = payment `id`.
- **Pagination:** cursor-based, `?limit=25&cursor=<id>` → `{ data: [], nextCursor: string|null }`. Max limit 100.
- **Filtering:** `?status=COMPLETED,FAILED&from=2026-01-01&to=...&q=search`.
- **Idempotency:** `Idempotency-Key: <uuid>` required where marked **[I]**.
- **Errors:** RFC 9457 problem+json:
  ```json
  { "type": "{APP_URL}/errors/validation_failed", "title": "Validation failed", "status": 422,
    "code": "validation_failed", "detail": "amount must be greater than 0",
    "errors": [{ "path": "amount", "message": "Must be greater than 0" }], "requestId": "req_..." }
  ```
  Codes: `unauthenticated` 401, `forbidden` 403, `email_not_verified` 403, `not_found` 404, `conflict` 409, `request_in_progress` 409, `validation_failed` 422, `idempotency_key_reused` 422, `invalid_transition` 409, `rate_limited` 429 (with `Retry-After`), `org_suspended` 403, `two_factor_required` 403, `invalid_challenge` 401 (a wallet signing request that is invalid, expired or already used), `wallet_not_linked` 401, `internal` 500 (generic: only the request id, never internals).
- **Rate limits** (per IP unless noted): auth 10/min, public checkout 60/min, intent creation 20/hour/parent, authenticated API 300/min per user.
- **Permissions** are named `resource:action`, checked via `authz.assert(ctx, 'payouts:create')`. Matrix in SECURITY_AND_COMPLIANCE.md §3.
- **The route toolkit** (`apps/web/lib/api/handler.ts`, built in M3) is how every endpoint is written: `handler({ name, auth: 'public'|'user'|'org', permission?, body?, query?, params?, idempotent?, rateLimit?, run })`. Order: request id → CSRF origin check on mutations (a foreign `Origin` is 403) → IP rate limit → authenticate (always against the **database**, never the cookie cache, so a signed-out or revoked session dies at once) → email-verified gate (403 `email_not_verified`; only `GET /me` opts out) → organization from `x-org-id` or the session (a non-member gets **404**, never 403) → permission → parse body/query/params with zod (422 `validation_failed` with per-field `errors`) → idempotency (`Idempotency-Key` UUID required where marked **[I]**; same key + same body replays the stored response with `Idempotency-Replayed: true`, a different body is 422) → run. It authenticates and authorizes **before** parsing, so an anonymous caller learns nothing about the input schema. Every response carries `x-request-id` and `Cache-Control: no-store`.

---

## 2. Auth & account (Better Auth handles `/api/auth/*`)

| Method | Path | Notes |
|---|---|---|
| * | `/api/auth/*` | Better Auth: sign-in/email, sign-out, verify-email, send-verification-email, request-password-reset, reset-password, get-session. **`sign-up/email` is closed (404)**: registration goes through `POST /api/v1/signup` below. 2FA (`two-factor/*`) is post-hackathon |
| POST | `/api/v1/signup` | public, 10/min/IP. **As built in M3 (onboarding merged into signup).** `{ name, email, password, accountType: "INDIVIDUAL"\|"BUSINESS", country, handle? (Individual, required), businessName? (Business, required) }` → `202 { status: "verify_email", email }`. Validates the password policy (≥ 10 characters, not a common password, no name/email in it) and the @handle, asks Better Auth to create the user (which emails the verification link; the user cannot sign in until it is clicked), then creates the organization (a personal org for an Individual) with an OWNER membership and ledger accounts. **The response is identical for an email that already has an account** (no account discovery). `GLOBAL` is rejected (422): post-hackathon |
| POST | `/api/v1/signup/complete` | authed. Recovery path: `{ accountType, country, handle?\|businessName?, name? }` creates the organization for a signed-in user who has none; idempotent (`201` created, `200` existing) |
| GET | `/api/v1/handles/{handle}/available` | public, 30/min/IP. Always `200`: `{ available: true, handle }` or `{ available: false, reason: "format"\|"reserved"\|"taken", message }`. Case-insensitive, a leading `@` is ignored |
| POST | `/api/v1/auth/wallet/challenge` | public, rate-limited (10/min/IP). `{ address }` → `{ message, nonce, expiresAt }`: SIWE-style text (domain, chain 1990, statement, single-use nonce, 10-min expiry) for **"Continue with QIE Wallet"** |
| POST | `/api/v1/auth/wallet/login` | public, rate-limited. `{ address, signature, nonce }` → verified with viem `verifyMessage`; the wallet must be linked and verified on a user (or the new-visitor path in ACCOUNT_TYPES §2 applies); creates the Better Auth session. A reused nonce → 401. Does not bypass email verification, 2FA or step-up |
| GET | `/api/v1/me` | `{ user, memberships:[{org, role}], activeOrgId }` |
| PATCH | `/api/v1/me` | name |
| POST | `/api/v1/me/active-org` | `{ orgId }` |

---

## 3. Organizations & team

| Method | Path | Perm | Body / notes |
|---|---|---|---|
| POST | `/orgs` **[I]** | authed | `{ name, country? }` → creator becomes OWNER; seeds ledger accounts |
| GET | `/orgs/current` | `org:read` | |
| PATCH | `/orgs/current` | `org:update` | `{ name, country, invoicePrefix, require2fa, approvalThreshold? ("500.00" or null) }` |
| GET | `/orgs/current/members` | `team:read` | |
| PATCH | `/orgs/current/members/{userId}` | `team:manage` | `{ role }`. Can't demote the last OWNER |
| DELETE | `/orgs/current/members/{userId}` | `team:manage` | |
| POST | `/orgs/current/invitations` **[I]** | `team:manage` | `{ email, role }` → email with token (7-day expiry) |
| GET | `/orgs/current/invitations` | `team:read` | |
| DELETE | `/orgs/current/invitations/{id}` | `team:manage` | revoke |
| POST | `/invitations/accept` | authed | `{ token }`; email must match the invite |
| GET | `/orgs/current/activity` | `audit:read` | audit log, paginated |

### Wallets
| Method | Path | Perm | Notes |
|---|---|---|---|
| POST | `/wallets/challenge` | `wallets:manage` | `{ address }` → `{ message, nonce, expiresAt }` (EIP-4361-style text, includes orgId, chainId, nonce; 10-min expiry) |
| POST | `/wallets` **[I]** | `wallets:manage` | `{ address, signature, nonce, label, isReceiving }` → verify with viem `verifyMessage`; nonce single-use |
| GET | `/wallets` | `org:read` | includes live balances `{ qusdcUnits, nativeWei }` (server reads chain, 15s cache). **`balances` is `null` when the chain cannot be read** (no deployment recorded for the chain yet, or every RPC failed): the UI says "unavailable", never an invented zero |
| PATCH | `/wallets/{id}` | `wallets:manage` | `{ label, isReceiving }` |
| DELETE | `/wallets/{id}` | `wallets:manage` | can't delete the receiving wallet while open invoices/links exist |

---

## 4. Recipients
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/recipients?q=&type=&verified=` | `recipients:read` | |
| POST | `/recipients` **[I]** | `recipients:manage` | `{ type, name, email?, country?, walletAddress, notes? }`; address checksummed; duplicate wallet in org → 409 |
| GET | `/recipients/{id}` | `recipients:read` | + stats (total paid, count, last paid) |
| PATCH | `/recipients/{id}` | `recipients:manage` | changing `walletAddress` resets `verifiedAt` and writes an audit log + security notification |
| DELETE | `/recipients/{id}` | `recipients:manage` | soft-archive |
| POST | `/recipients/{id}/verification-request` | `recipients:manage` | emails the recipient a link `/v/{token}` to sign an ownership message |
| GET | `/recipients/{id}/payments` | `payments:read` | |
| GET/POST | `/public/recipient-verification/{token}` | public | GET → message to sign; POST `{ signature }` → sets `verifiedAt` |

---

## 5. Customers & invoices
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET/POST | `/customers` **[I on POST]** | `invoices:read` / `invoices:manage` | |
| GET/PATCH | `/customers/{id}` | | |
| GET | `/invoices?status=&customerId=&q=` | `invoices:read` | |
| POST | `/invoices` **[I]** | `invoices:manage` | `{ customerId \| customer:{...}, issueDate, dueDate, lineItems:[{description, quantity:"1.5", unitPrice:"100.00"}], discount:"0", taxRate:"7.5", notes?, footer? }` → DRAFT with server-computed totals and the next number |
| GET | `/invoices/{id}` | `invoices:read` | includes payments + timeline |
| PATCH | `/invoices/{id}` | `invoices:manage` | DRAFT only (otherwise 409) |
| POST | `/invoices/{id}/send` | `invoices:manage` | `{ message? }` → SENT, emails customer, posts receivable |
| POST | `/invoices/{id}/cancel` | `invoices:manage` | not when PAID |
| POST | `/invoices/{id}/duplicate` **[I]** | `invoices:manage` | |
| GET | `/invoices/{id}/pdf` | `invoices:read` | `application/pdf` |
| POST | `/invoices/{id}/payment-link` **[I]** | `links:manage` | creates a link tied to the invoice for the outstanding amount |

## 6. Payment links
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/links?status=` | `links:read` | |
| POST | `/links` **[I]** | `links:manage` | `{ title, description?, amount:"200.00", singleUse, expiresAt? }` |
| GET | `/links/{id}` | `links:read` | + payments |
| PATCH | `/links/{id}` | `links:manage` | `{ title, description, expiresAt, status: ACTIVE\|DISABLED }`; amount is immutable once any payment exists |
| GET | `/links/{id}/qr.svg` | `links:read` | |

## 7. Payments (payouts and all payment records)
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/payments?direction=&kind=&status=&from=&to=&q=` | `payments:read` | unified transaction history |
| GET | `/payments/{id}` | `payments:read` | + events timeline, explorer URL |
| POST | `/payments/quote` | `payouts:create` | `{ recipientId, amount }` → `{ amountUnits, feeUnits, senderPaysUnits, feeBps, networkFeeEstimate:{ nativeWei, usdDisplay? } }` |
| POST | `/payments` **[I]** | `payouts:create` | `{ recipientId, amount, description? }` → PENDING_APPROVAL or AWAITING_FUNDING; returns the tx params `{ ref, router, token, recipient, amountUnits, feeUnits, chainId }` |
| POST | `/payments/{id}/approve` | `payouts:approve` | approver ≠ requester |
| POST | `/payments/{id}/reject` | `payouts:approve` | `{ comment }` |
| POST | `/payments/{id}/submitted` | `payouts:create` | `{ txHash }` → SETTLING |
| POST | `/payments/{id}/confirm` | `payments:read` | **The fast confirmation** (CLAUDE.md rule 4, 29 Nov 2026). No body. The server reads the reported transaction's receipt and the router's logs itself and, once the transaction is `CONFIRMATIONS` (3) blocks deep, applies its router events through the indexer's own entry point. Answers `{ progress, payment }` where `progress` is `{state:'pending'}` (no receipt), `{state:'confirming', confirmations, required}` (mined, nothing applied yet), `{state:'applied', events}`, `{state:'reverted'}` (the reconciler fails the payment, reason `reverted`), `{state:'no_router_event'}`, `{state:'not_sent'}` or `{state:'settled'}` (already final). Idempotent with the indexer. 120 requests a minute per user |
| POST | `/payments/{id}/cancel` | `payouts:create` | only before the transaction is reported (DRAFT, PENDING_APPROVAL, AWAITING_FUNDING) |
| GET | `/payments/{id}/receipt.pdf` | `payments:read` | |
| GET | `/payments/export.csv?…filters` | `reports:export` | streamed CSV |

## 8. Batches
| Method | Path | Perm | Notes |
|---|---|---|---|
| POST | `/batches/validate` | `payouts:create` | multipart CSV (≤ 1 MB, ≤ 200 rows) → `{ rows:[{row, name, wallet, amount, reference, recipientId?, errors:[]}], validCount, totalUnits, feeUnits }`. Nothing is persisted |
| POST | `/batches` **[I]** | `payouts:create` | `{ name, fileName, rows:[validated rows] }` → re-validates server-side, creates the Batch + line Payments (`BATCH_PAYOUT`), unknown wallets auto-create recipients (flag `createdFromBatch`) |
| GET | `/batches`, `/batches/{id}` | `payments:read` | |
| POST | `/batches/{id}/approve` / `reject` | `payouts:approve` | |
| GET | `/batches/{id}/tx-params` | `payouts:create` | `{ batchRef, token, refs[], recipients[], amounts[], totalUnits, feeUnits, router }` |
| POST | `/batches/{id}/submitted` | `payouts:create` | `{ txHash }` |
| POST | `/batches/{id}/confirm` | `payments:read` | The fast confirmation for the batch's one transaction (see `/payments/{id}/confirm`): every line and `BatchSettled` are applied together once it is 3 blocks deep. Answers `{ progress, batch }` |
| GET | `/batches/{id}/report.csv` | `reports:export` | per-line status + tx hash |
| GET | `/batches/template.csv` | authed | sample file |

CSV columns: `name,email,wallet,amount,reference` (header required; `email`, `reference` optional). Row errors: `invalid_address`, `amount_invalid`, `amount_too_many_decimals`, `duplicate_wallet`, `name_required`, `wallet_is_own_wallet`.

## 9. Dashboard, treasury, reports, notifications
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/dashboard/summary?range=30d` | `org:read` | `{ balances, collectedUnits, paidOutUnits, feesUnits, counts:{pending,completed,failed}, outstandingInvoicesUnits, series:[{date, inUnits, outUnits}] }` |
| GET | `/treasury` | `org:read` | wallets + balances + deposit info + `getQusdcUrl` (QIEDEX) |
| GET | `/reports/summary?from=&to=&groupBy=month\|recipient\|customer` | `reports:read` | |
| GET | `/notifications?unread=1` | authed | |
| POST | `/notifications/read` | authed | `{ ids? }` (all if empty) |
| GET | `/notifications/stream` | authed | SSE; optional (polling every 15s is the fallback) |

## 10. Public (no auth)
| Method | Path | Notes |
|---|---|---|
| GET | `/public/invoices/{publicId}` | invoice view model (org name/logo, line items, totals, status, receiving wallet short form). The first GET by a non-member sets `firstViewedAt` and moves SENT→VIEWED |
| GET | `/public/invoices/{publicId}/pdf` | |
| POST | `/public/checkout/invoice/{publicId}/intent` **[I]** | see PAYMENT_ENGINE.md §4.1. **No amount parameter:** the intent is always the full outstanding amount (`totalUnits − paidUnits`); partial payments are H1 |
| GET | `/public/links/{slug}` | |
| POST | `/public/checkout/link/{slug}/intent` **[I]** | |
| POST | `/public/payments/{paymentId}/submitted` | `{ ref, txHash }`: ref must match (acts as a bearer secret) |
| GET | `/public/payments/{paymentId}?ref=` | status polling (every 3s on checkout) |
| POST | `/public/payments/{paymentId}/confirm` | `{ ref }` (the bearer secret): the fast confirmation for a checkout payment (see `/payments/{id}/confirm`). Answers `{ progress, payment }`; the checkout calls it every 2 s once the payer's transaction is reported. Nothing the browser sends can complete a payment |
| GET | `/public/receipts/{paymentId}` | only COMPLETED payments; shows parties, amount, fee, tx link |
| GET | `/public/config` | `{ chainId, router, tokens:[{symbol,address,decimals}], explorerUrl, rpcUrls }` |

### Built in M7 / M8: how it differs from the tables above (hackathon scope)

- **Not built:** `PATCH /invoices/{id}` (so there is no edit page: a draft is sent as is, or cancelled and duplicated), `/customers/{id}`, `/invoices/{id}/payment-link`, `/links/{id}/qr.svg` (the QR code is drawn in the browser from the link), `/public/config` (the checkout page reads the token and fee on the server), `/payments/{id}/receipt.pdf` (the public `/public/receipts/{paymentId}/pdf` serves it) and `/public/recipient-verification/*`.
- **Added:** `GET /public/receipts/{paymentId}/pdf`. `/invoices/{id}/pdf` and the public PDFs are rendered with `@react-pdf/renderer` from the same data and wording as the on-screen paper (`apps/web/lib/paper-layout.ts`).
- `GET /invoices` also returns `summary` (outstanding, overdue, paid in the last 30 days). Its `status` filter follows the status a person sees: a sent invoice past its due date is **OVERDUE** before the hourly job has flipped it, so the Overdue tab has it and the Sent tab does not.
- **The first view that marks an invoice VIEWED is done by the `/i/{publicId}` page, not by `GET /public/invoices/{publicId}`:** only the page can tell a visitor from a signed-in member of the sending organization. The API read never changes anything.
- **A reusable link never shares a `ref` between payers** (the router settles a `ref` once), so its intent is always fresh; an unused intent for an invoice or a single-use link made in the last 30 minutes is returned again. Intents are limited to 20 per hour per invoice or link per IP, on top of the default 60 requests a minute per IP.
- The public payment status and `submitted` endpoints take the payment's `ref` as the bearer secret; a wrong ref, a wrong id and "not a checkout payment" all answer 404.
- The `Idempotency-Key` on a public intent is scoped to the caller's IP.

### Built in M9 / M10: how it differs from the tables above (hackathon scope)

- **Batches (§8):** built as specified except: **no approval** (`/batches/{id}/approve|reject` are not built: a batch is created straight to AWAITING_FUNDING); `POST /batches` takes the validated rows as TEXT (`{ name, fileName, rows:[{name,email?,wallet,amount,reference?}] }`) and **re-validates every row**, refusing the whole batch with a 422 that names the first problem rows; an unknown wallet creates a recipient flagged `createdFromBatch` (new column on `Recipient`); a wallet that matches an **archived** recipient is a row error `recipient_archived` (extra code), as are `email_invalid`, `name_too_long` and `reference_too_long`. Row numbers are spreadsheet rows (the header is row 1). `POST /batches/validate` also returns `fee`, `senderPays`, `feeBps` and `newRecipients` for the summary. `GET /batches/{id}` returns the lines with their live status (the page polls it); `POST /batches/{id}/cancel` (only before signing) is added. `GET /batches/{id}/report.csv` is CSV-injection safe. There is no batch detail PAGE.
- **Bulk engine paths:** creating, reporting (→ SETTLING) and cancelling the lines of a batch are set-based statements in `state-machine-writes.ts` / `state-machine.ts` (the only files that may write a Payment), not one transition per line: a 200-line batch is a handful of queries. Per-line `reconcile-payment` jobs are not queued for batch lines; the one-minute reconcile sweep finds them.
- **Fee on a batch** = the SUM of each line's own floored fee (the router charges per line), approved together with the total as one exact allowance.
- **Dashboard (§9):** `GET /dashboard/summary?range=7d|30d|90d` as specified, plus `balances` (each verified wallet's QUSDC and QIE read from the chain, `null` when unreadable) and `recent` (the latest 8 payments). `/treasury`, `/reports/summary` and notifications are after the hackathon.
- **Payments (§7):** `GET /payments` gained `ref`, invoice number, customer name and link title in `q`, and every row has a `counterparty` in words. `GET /payments/export.csv` (permission `reports:export`) streams the same filters in pages of 500 (at most 20,000 rows).
- **Network fee:** `GET /api/v1/network-fee?action=payout|pay|batch&lines=n` → `{ available: true, usd:{units,display}, source:'oracle'|'qiedex', ageSeconds }` or `{ available: false, reason }` with reason `no_feed | unavailable | mismatch`. Source order (founder decision, 26 Nov 2026): the QIE Oracle if fresh (≤ 1 h); otherwise the QIEDEX `/tokens` price (labelled "price from QIEDEX"); hidden only when neither is available, or both are fresh and differ by more than 5%. Display only; never used for a payment amount.

### Built in M8b: Pay with QIE (hackathon scope)

- **Added (public):** `GET /public/swap/pay-with-qie?amountOut=<base units>&from=<wallet>`. It answers 200 with `{ available: true, tx:{to,data,valueWei,chainId}, amountOutUnits, amountInWei, maxAmountInWei, priceImpactBps, totalCostPct, deadline, maxUsdFor3PctImpact }` or `{ available: false, reason: 'token_unverified'|'price_impact'|'unsupported_route'|'dex_unavailable'|'amount_invalid'|'not_configured', message }` (a normal answer, not an error). 422 for a missing or non-numeric amount or a bad wallet. Rate limited to 20 per minute per IP.
- The token (the settlement token), the QIEDEX router and the recipient (the payer's own wallet) are fixed on the server; the caller sends only the shortfall and its wallet. The unsigned transaction from QIEDEX `/swap` is re-checked field by field before it is returned (router, chain, recipient, exact-output, amount, decoded calldata, no approval, impact).
- **`qieNeededWei`** (added 26 Nov 2026) is the QIE the wallet must hold: the quote's maximum plus a 0.005 QIE reserve for network fees (`QIE_GAS_RESERVE_WEI`). The checkout compares it with the wallet's own balance and, when short, shows how much the wallet holds and offers no swap button. QIEDEX's `INSUFFICIENT_BALANCE` danger warning (the SENDER holds less QIE than the swap can cost) is **not** a reason to refuse the quote; any other danger warning, or a confirmation request without it, still is (`unsupported_route`).
- **Checkout pages** (`/i/{publicId}`, `/p/{slug}`) pass the merchant's receiving wallet (public) to the page, which refuses a payment from that same wallet (`OWN_WALLET_MESSAGE` in `packages/core/src/checkout/self-pay.ts`). The signing step checks again against the server's intent before anything is approved or signed.
- **Not a payment endpoint:** the swap is a separate transaction the payer signs; the payment itself is still the normal intent and `pay()` flow, and only the indexer completes it. `not_configured` is the answer wherever no QIEDEX router is known (every network except QIE Mainnet, unless `QIEDEX_API_URL` and `QIEDEX_ROUTER` point at a local mock).

## 11. Admin (`PLATFORM_ADMIN`, 2FA required)
| Method | Path | Notes |
|---|---|---|
| GET | `/admin/overview` | totals, 24h/7d/30d volume, active orgs, failure rate |
| GET | `/admin/orgs`, `/admin/orgs/{id}` | |
| POST | `/admin/orgs/{id}/suspend` / `unsuspend` | `{ reason }` required; audited |
| GET | `/admin/users` | |
| GET | `/admin/payments?status=FAILED,UNDER_REVIEW` | |
| POST | `/admin/payments/{id}/resolve` | `{ resolution: 'accept_as_settled'\|'mark_failed', reason }`; **`reason` required**; audited. Only valid for UNDER_REVIEW payments. `accept_as_settled` → SETTLED_ON_CHAIN → COMPLETED with the ledger posted from the on-chain values; `mark_failed` → FAILED (PAYMENT_ENGINE.md §3.5) |
| GET | `/admin/audit` | |
| GET | `/admin/health` | `{ db, rpc:[{url, ok, latencyMs, head}], indexer:{ lastBlock, head, lagBlocks, lastTickAt }, queue:{ pending, failed } }` |

## 12. Webhooks (H2 scaffolding)
`POST /api/v1/webhooks/{providerId}`: raw body; `provider.verifyWebhook()`; stores the event; 200 fast; processing happens in a job. Unknown provider → 404.

## 13. Health
`GET /api/health` → `{ ok, version, commit, indexer }` (no auth, no secrets). `indexer` is `null` until the worker has ticked once, then `{ chainId, lastBlock, head, lag, lastTickAt, stale, lastError }` (block numbers as strings; `stale` = no tick for over 60 s; `lastError` is a short, URL-free message). `ok` never depends on the worker or the database.