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
  { "type": "https://tidewire.app/errors/validation_failed", "title": "Validation failed", "status": 422,
    "code": "validation_failed", "detail": "amount must be greater than 0",
    "errors": [{ "path": "amount", "message": "Must be greater than 0" }], "requestId": "req_..." }
  ```
  Codes: `unauthenticated` 401, `forbidden` 403, `not_found` 404, `conflict` 409, `request_in_progress` 409, `validation_failed` 422, `idempotency_key_reused` 422, `invalid_transition` 409, `rate_limited` 429, `org_suspended` 403, `two_factor_required` 403, `internal` 500.
- **Rate limits** (per IP unless noted): auth 10/min, public checkout 60/min, intent creation 20/hour/parent, authenticated API 300/min per user.
- **Permissions** are named `resource:action`, checked via `authz.assert(ctx, 'payouts:create')`. Matrix in SECURITY_AND_COMPLIANCE.md §3.

---

## 2. Auth & account (Better Auth handles `/api/auth/*`)

| Method | Path | Notes |
|---|---|---|
| * | `/api/auth/*` | Better Auth: sign-up/email, sign-in/email, sign-out, verify-email, forget-password, reset-password, two-factor/* |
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
| GET | `/wallets` | `org:read` | includes live balances `{ qusdcUnits, nativeWei }` (server reads chain, 15s cache) |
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
| POST | `/payments/{id}/cancel` | `payouts:create` | |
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
| GET | `/public/receipts/{paymentId}` | only COMPLETED payments; shows parties, amount, fee, tx link |
| GET | `/public/config` | `{ chainId, router, tokens:[{symbol,address,decimals}], explorerUrl, rpcUrls }` |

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
`GET /api/health` → `{ ok, version, commit }` (no auth, no secrets).