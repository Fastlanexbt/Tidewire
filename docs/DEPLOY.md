# Tidewire: deploying to Vercel (Hobby plan, no always-on worker)

Everything runs on **Vercel's free Hobby plan**. There is no Railway, no Docker and no always-on worker. The things the worker used to do are done by `syncOnce` (in `packages/core/src/sync/`), which runs inside short serverless functions. Facts this setup is built around (checked in Vercel's documentation): Hobby functions can run up to 300 s; Hobby **cron jobs run at most once a day** (a more frequent expression makes the deployment fail) and may fire anywhere in the scheduled hour; runtime logs are kept for about **1 hour**; the default function region is `iad1` (Washington D.C.). Daemons/always-on processes are not used.

Rules (CLAUDE.md "Deployment commands"): the founder does all git work and sets every secret value in the Vercel dashboard (or with `vercel env add` typed by hand); Claude Code deploys with `vercel deploy --prod` only when told "deploy" and never reads or prints secret values; the Vercel project is **not** connected to GitHub, so a push never deploys; production database migrations and mainnet transactions are the founder's.

## 1. How it fits together

```
Browser ──▶ Vercel (Next.js, region iad1) ──▶ Neon Postgres (same region)
                │  ▲
                │  └── /api/internal/sync   (Bearer CRON_SECRET)  ◀── GitHub pinger every 15 min,  Vercel cron once a day
                ▼
         QIE Mainnet (read-only RPC) ◀── syncOnce: indexer + reconcile + expiries
```

`syncOnce` takes a lease (one atomic UPDATE in the `SyncLock` table, so concurrent callers cannot both run), reads router logs from the saved cursor (the router's deployment block the first time) up to the head minus `CONFIRMATIONS`, applies them through the existing state machine and ledger, advances the cursor in the same transaction as each block's events, then runs the periodic work inside the time left. It is idempotent and resumes by itself after hours without a call. **Payment truth is unchanged:** only router events read from the chain move a payment to a final state; the browser can only move it to "Confirming on QIE".

Who calls it, with which budget:

| Caller | When | Budget | Notes |
|---|---|---|---|
| `GET /api/internal/sync` | GitHub pinger every 15 min; Vercel cron once a day (04:00 UTC); any external scheduler (cron-job.org) | 35 s, 100,000 blocks, in the background | Needs `Authorization: Bearer <CRON_SECRET>` (constant-time compare). 401 without it, 503 if `CRON_SECRET` is not set. With it: **answers `200 {"ok":true,"accepted":true}` at once** and runs the sync after the response (Next's `after`), so a scheduler with a 30 s limit never waits. The outcome is the `SyncRun` row and `/api/health` (`lastRun`, `lastError`), not the response body |
| `GET /api/v1/public/payments/{id}?ref=` (the checkout's status poll, every 3 s) | only while that payment is `AWAITING_FUNDING` or `SETTLING` | 6 s, 5,000 blocks, no periodic work | **At most one sync per ~3 s across all callers** (the lease's minimum interval), so strangers cannot hammer the RPC or the database |
| Any signed-in `/app`, `/home` or Individual page | when the last good sync is older than **20 s** (was 60 s until 29 Nov 2026: the GitHub pinger turned out to run only every 35 to 62 minutes) | 20 s, in the background after the page is sent (`after()`) | The page never waits for it. The check is one primary-key read; a sync that finds nothing new is one block-number call plus one `getLogs`; the lease lets one sync run at a time |
| `POST /api/v1/payments/{id}/confirm`, `/batches/{id}/confirm`, `/public/payments/{id}/confirm` (the fast confirmation) | every 2 s from the Send, batch and checkout screens while their transaction is confirming; every 4 s from History and Home for rows that say Confirming | reads the receipt of ONE transaction; no sync | Applies the transaction's own router events once it is `CONFIRMATIONS` blocks deep, through the indexer's entry point (CLAUDE.md rule 4). Idempotent with the indexer |
| `pnpm dev` worker (local only) | continuous | n/a | Same indexer code; not used in production |

Periodic work moved from pg-boss into `syncOnce`: reconcile payments stuck in `SETTLING` (every sync); expire payment intents (every sync); expire payment links, mark overdue invoices, delete old idempotency keys (at most every 10 minutes). There is **no notification or email queue to flush**: the `notify` jobs the state machine writes have no consumer (notifications are after the hackathon) and auth emails are sent inline.

Every run that did work writes one row to `SyncRun` (time, trigger, blocks, events, duration, error; newest 1,000 kept; the frequent page and status runs prune on about one run in ten); `/api/health` shows the latest. Never secrets or request bodies.

## 2. What a payer and an owner will notice (worst cases, plainly)

- **Checkout page open (the payer):** the page confirms within seconds of the transaction being final: block inclusion, plus `CONFIRMATIONS` (3) blocks, plus up to 3 s until the next poll, plus a few seconds for the sync. Typical **10 to 30 seconds** (the live mainnet test completed in about 30 s). If many checkouts poll at once, each still sees a sync at least every ~3 s.
- **No page open anywhere:** a payment is applied by the next pinger run: normally **within about 15 minutes in the worst case** when nobody has the app open (the pinger runs every 15 minutes). GitHub starts scheduled runs late and sometimes skips them; in a bad stretch it can be **30 minutes or more**, and if the pinger is not set up at all the only backstop is the **daily** Vercel cron (up to 24 hours, anywhere within the 04:00 hour). The owner who opens any signed-in page triggers a catch-up in the background, so refreshing the page a few seconds later shows it.
- `/api/health` reports `stale: true` when the last successful sync is older than **45 minutes** (three missed 15-minute runs) or the cursor is more than **5,000 blocks** behind. Use the free external scheduler (section 7) for every-minute calls if you want tighter than 15 minutes.
- **Stuck `SETTLING` payments** (the payer signed, the transaction failed or never mined) are cleaned up by the reconcile step: after 60 s a receipt that says "reverted" fails the payment; a transaction that never appears is failed after 30 minutes.
- A first sync on a new deployment catches up from the router's deployment block (block 12,188,993 on mainnet) at up to 100,000 blocks per call; several calls may be needed, which the pinger provides within minutes.

## 3. Vercel project settings (set once)

| Setting | Value |
|---|---|
| Project name | `tidewire` |
| Framework preset | Next.js |
| **Root Directory** | `apps/web` |
| Include source files outside of the Root Directory | **On** (the workspace packages live in `packages/`) |
| Install Command | default (`pnpm install`; the lockfile and `packageManager` field at the repo root pick pnpm) |
| Build Command | from `apps/web/vercel.json`: `pnpm --filter @tidewire/db run generate && next build` (generates the Prisma client first) |
| Output directory | default |
| Node.js version | 22.x or 24.x (the repo says `>=22 <25`) |
| Function region | **`iad1`** (set in `apps/web/vercel.json`). **It must match your Neon region**: in Neon, open the project and check the region; `us-east-1` (N. Virginia) is next to `iad1`. If Neon is elsewhere, change `regions` in `apps/web/vercel.json` to the nearest region |
| Git | **not connected** (decline any "connect Git repository" prompt) |
| Functions | `maxDuration` is set per route in code (`/api/internal/sync` 60 s); the Hobby ceiling is 300 s |
| Cron | `apps/web/vercel.json` has one entry, `0 4 * * *` (once a day; never more often on Hobby) |

`NEXT_PUBLIC_*` variables are inlined into the browser bundle **at build time**: set them before the first production deploy and redeploy if they change.

## 4. Environment variables (names, purpose, example format; never real values)

Set in the Vercel dashboard (Project > Settings > Environment Variables) or with `vercel env add NAME production` typed by hand. `vercel env ls` lists names only. If you also deploy **previews**, set the same variables for the Preview environment, otherwise a preview refuses to start (that is intended: production mode refuses a half-configured app). The app validates all of this at start and names any bad variable (never its value).

| Variable | Required in production | Example format | Purpose |
|---|---|---|---|
| `NODE_ENV` | set by Vercel (`production`) | `production` | Turns on the production guards below |
| `APP_URL` | **yes** | `https://tidewire.vercel.app` | The public address (https, not localhost). Links in emails, the wallet sign-in domain, CSRF origin check |
| `NEXT_PUBLIC_APP_URL` | **yes** | same as `APP_URL` | Browser copy of the address; must equal `APP_URL` |
| `BETTER_AUTH_URL` | optional | same as `APP_URL` | Defaults to `APP_URL` (also the only trusted origin for sign-in) |
| `LEGACY_REDIRECT_HOST` | optional | `tidewire-pay.vercel.app` | An OLD host: every page on it is permanently (308) redirected to `APP_URL`, path and query kept, EXCEPT `/api/internal/sync`, so the GitHub pinger keeps working. Read at build time by `next.config.ts` (`apps/web/lib/host-redirects.ts`). Also, when `APP_URL` is an apex domain, `www.` redirects to it |
| `BETTER_AUTH_SECRET` | **yes** | 40+ random characters | Signs sessions. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` |
| `DATA_ENCRYPTION_KEY` | **yes** | base64 of 32 random bytes | Encrypts sensitive customer fields. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. **Changing it makes existing encrypted data unreadable** |
| `DATABASE_URL` | **yes** | `postgresql://USER:PASSWORD@ep-xxxx-pooler.REGION.aws.neon.tech/tidewire_prod?sslmode=require` | The production database. For Vercel use Neon's **pooled** host (contains `-pooler`). Migrations use the direct host (section 6) |
| `CHAIN_ID` | **yes** | `1990` | Production refuses anything but QIE Mainnet |
| `NEXT_PUBLIC_CHAIN_ID` | **yes** | `1990` | Must equal `CHAIN_ID` |
| `EMAIL_TRANSPORT` | **yes** | `smtp` or `resend` | How email is sent. Production refuses `console`. `smtp` uses an ordinary mail server (for example Gmail); `resend` uses the Resend API (section 8) |
| `SMTP_HOST` | if `smtp` | `smtp.gmail.com` | The mail server |
| `SMTP_PORT` | if `smtp` | `465` | 465 is implicit TLS (secure); another port starts plain and upgrades with STARTTLS |
| `SMTP_USER` | if `smtp` | `you@gmail.com` | The login. Set it as **Sensitive** |
| `SMTP_PASSWORD` | if `smtp` | 16 letters, for example `abcd efgh ijkl mnop` | For Gmail an **App Password** (not the account password). Set it as **Sensitive** |
| `RESEND_API_KEY` | if `resend` | `re_...` | Resend API key (section 8); not needed, and best removed, when the transport is `smtp` |
| `EMAIL_FROM` | **yes** | `Tidewire <you@gmail.com>` | Sender shown on emails (sign-in codes included; the display name should be `Tidewire`). To move to a verified domain on Resend or Brevo, change only `EMAIL_TRANSPORT`, the matching credentials and this value; no code changes. With Gmail it must be the same address as `SMTP_USER` (the app refuses to start otherwise) |
| `CRON_SECRET` | **yes** | 48+ random characters | Protects `/api/internal/sync`. Vercel's cron sends it automatically as `Authorization: Bearer ...`. Use the **same value** as the GitHub secret (section 7) |
| `QIE_RPC_URLS` | optional | `https://rpc5mainnet.qie.digital/,https://rpc1mainnet.qie.digital/` | Comma-separated RPCs; default is QIE's list in the measured order (rpc5, rpc1, rpc2, rpc3, rpc4). Production refuses a local node |
| `CONFIRMATIONS` | optional | `3` | Blocks to wait before a payment is final. Keep 3 |
| `INDEXER_MAX_RANGE` | optional | `2000` | Blocks per `getLogs` call (QIE rejects more than 10,000; the code caps it) |
| `INDEXER_POLL_MS` | not used | | Only the local always-on worker uses it |
| `FEE_ESTIMATE_CHAIN_ID` | leave unset | `1990` | Only for previewing mainnet fee estimates on a laptop |
| `QIEDEX_API_URL`, `QIEDEX_ROUTER` | **leave unset** | | Local mock only. Mainnet's QIEDEX router and API are built in |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | strongly recommended (set both or neither) | `https://xxx.upstash.io`, token | A shared rate limiter. Without it each serverless instance counts on its own, so limits are weaker |
| `SENTRY_DSN` | optional | `https://...@sentry.io/...` | Error reporting, if you add it |
| `MAINTENANCE_MODE` | optional | `false` | Feature flag |
| `DEV_TEST_WALLET_ENABLED` | leave unset / `false` | | Boot fails if `true` in production or on chain 1990 |
| `GAS_DRIP_PRIVATE_KEY` | **never** | | Worker-only key; not used in the hackathon |
| `TEST_DATABASE_URL` | **never in Vercel** | | Tests only |
| `LOCAL_PRODUCTION_CHECK` | **never in Vercel** | `true` | Lets a developer machine run a production build against the local chain. Refused when `VERCEL` is set |
| `VERCEL`, `VERCEL_ENV`, `VERCEL_GIT_COMMIT_SHA` | set by Vercel | | `/api/health` shows the first 12 characters of the commit when Vercel provides it |

Not environment variables: the **router address and deployment block** and the **QUSDC address** come from `packages/chain/src/addresses.ts` (generated by the deploy script, committed); the **QIE Oracle** address and the QIEDEX mainnet router are constants in `packages/chain`. Production **refuses to start** if: `CHAIN_ID` is not 1990; the address is not `https` or is localhost; `DATABASE_URL`/`QIE_RPC_URLS` point at a local machine; the auth secret or encryption key looks like a placeholder; `CRON_SECRET` is missing; email is not Resend; the recorded chain-1990 deployment is missing, is a mock token, is not the QUSDC in docs/QIE_ECOSYSTEM.md, or is the local router.

## 5. Security headers and cookies

Set by `apps/web/middleware.ts` on every response (code: `apps/web/lib/security/headers.ts`, tests in `security.test.ts`): a per-request **nonce-based CSP** (`script-src 'self' 'nonce-…' 'strict-dynamic'`, no `unsafe-eval`, `connect-src 'self' https://*.qie.digital` plus the local RPC only on the local chain, `frame-ancestors 'none'`, `object-src 'none'`, `upgrade-insecure-requests`), **HSTS** (1 year, production only), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, a strict `Referrer-Policy`, and a `Permissions-Policy`. Wallets are browser extensions (QIE Wallet, MetaMask) that talk to the page through `window.ethereum`, which a CSP does not restrict; explorer links are plain navigations. Cookies: Better Auth sets `Secure` in production, `HttpOnly` and `SameSite=Lax`; mutating API calls also check the `Origin` header. Browser source maps are off.

## 6. Production database (Neon `tidewire_prod`), repeatable procedure

You run these; Claude Code never touches the production database. Use the **direct** Neon connection string (no `-pooler`) in `.env.mainnet` as `PROD_DATABASE_URL` for migrations; use the **pooled** one as `DATABASE_URL` in Vercel.

```
node scripts/migrate-prod.mjs            # read-only: applied vs pending (prisma migrate status)
node scripts/migrate-prod.mjs --apply    # prisma migrate deploy (never migrate dev, never db push)
node scripts/migrate-prod.mjs --verify   # read-only: every migration applied, the ledger triggers exist, no demo accounts
```

The script reads `PROD_DATABASE_URL` from the git-ignored `.env.mainnet` inside its own process, never prints it (only the database name), refuses a name that does not contain "prod" and refuses if it equals the dev or test database. The migrations create everything the database enforces: the append-only ledger and audit tables (`forbid_mutation` triggers), the **balanced-ledger constraint trigger** (`ledger_balanced_check`), the immutable quoted amount, and the sync tables (`SyncLock`, `SyncRun`). `--verify` checks each trigger by name.

**Seed:** none is needed. Do **not** run `pnpm db:seed` against production: it creates demo users with a published password. It refuses to run when `NODE_ENV=production`, on Vercel, with `CHAIN_ID=1990`, with a public https `APP_URL`, or when `DATABASE_URL` names a database containing "prod". The first real user signs up through the app. To make **yourself** a platform admin (needed only for the test-email route below), run once in Neon's SQL editor after you have signed up and verified your email: `UPDATE "User" SET "platformRole" = 'PLATFORM_ADMIN' WHERE email = 'you@example.com';`

## 7. The sync pinger (free)

**GitHub (default).** `.github/workflows/sync.yml` calls `/api/internal/sync` every 15 minutes. After you push, add two repository secrets (GitHub > Settings > Secrets and variables > Actions): `APP_URL` (e.g. `https://tidewire.vercel.app`, no trailing slash) and `CRON_SECRET` (the same value as in Vercel). Until both exist the job exits quietly. To test it, run the workflow manually (Actions > sync > Run workflow). GitHub may start runs late or skip some, and disables scheduled workflows after 60 days without repository activity.

**Every minute (optional): cron-job.org or any free external scheduler.** Create a job with: URL `https://YOUR-APP/api/internal/sync`; method `GET`; schedule every 1 minute; one request header `Authorization` with the value `Bearer YOUR_CRON_SECRET`; optional header `x-sync-trigger: pinger` (a label for the run log); timeout 60 s. A call that finds another sync running answers `{"ok":true,"skipped":"locked"}`, which is normal. Neon's free compute suspends after about 5 idle minutes; a frequent pinger keeps it awake (and uses more of the free compute hours), and the app tolerates a cold start (the database client waits up to 30 s).

## 8. Real email (Gmail SMTP, or Resend)

### 8a. Gmail SMTP (`EMAIL_TRANSPORT=smtp`)

`packages/email/src/transport.ts` has an SMTP transport (nodemailer). For Gmail: turn on 2-Step Verification for the sending Google account, create an **App Password** (Google Account > Security > 2-Step Verification > App passwords; 16 letters shown in groups of four, spaces are ignored), and set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=<that account>`, `SMTP_PASSWORD=<the app password>` and `EMAIL_FROM=Tidewire <that same address>`. Gmail only sends mail whose From address is the account that logged in, and the app checks this at start. Limits: a personal Gmail account may send about 500 messages a day, and mail from a free address can land in spam folders; a verified domain (8b) is better for real users. A login problem shows as `EAUTH` / reply 535 (wrong user or password, or the app password belongs to another account).

### 8b. Resend (`EMAIL_TRANSPORT=resend`)

The Resend transport already exists (`packages/email/src/transport.ts`), chosen by `EMAIL_TRANSPORT=resend` (the SMTP transport above is the other option); verification, password-reset and invoice emails have an HTML and a plain-text part, are built from `APP_URL`, and never log bodies or tokens (the console transport, which prints links, is refused in production).

1. Create a Resend account, then an **API key** (Resend dashboard > API Keys) and set `RESEND_API_KEY`.
2. **With a domain (recommended):** Resend > Domains > Add Domain, then add the DNS records it shows at your DNS host (SPF and DKIM, plus optionally DMARC), wait until it says Verified, and set `EMAIL_FROM` to `Tidewire <no-reply@yourdomain>`.
3. **Without a domain:** Resend's test sender (`onboarding@resend.dev`) delivers **only to the email address of your own Resend account**. Verification and password-reset emails to anyone else will **not arrive**, so other people cannot finish sign-up. Simplest hackathon-safe options, in order: (a) buy any cheap domain and verify it (about ten minutes); (b) create the demo/judge accounts yourself, sign each up with an address you control, verify it, and hand over credentials; (c) a demo mode that completes verification without email is **proposed but not built** (it would be an explicit env flag, off by default, shown as a banner on the sign-up pages and reported by `/api/health`, so it could never be switched on silently).
4. **After deploying, send yourself one test email.** Sign in as your admin account, open the browser console on the site and run:
   `fetch('/api/v1/admin/test-email', { method: 'POST' }).then(r => r.json()).then(console.log)`
   It sends one message to your own address only (admin-only, rate-limited to 3 per 5 minutes, no token or link in it) and answers `{ sent: true, transport: 'resend' }` or `{ sent: false }`.

## 9. Local checks before a deploy

```
pnpm format:check && pnpm typecheck && pnpm lint && pnpm test
pnpm build                                   # with placeholder env values this still builds; it does not start the app
pnpm check:bundle                            # no server secret in the browser bundle
LOCAL_PRODUCTION_CHECK=true  pnpm --filter @tidewire/web start   # a production-mode server on the local chain (see CLAUDE.md)
node scripts/smoke-prod.mjs http://localhost:3000                # read-only smoke test
```

## 10. Deployment checklist (in order)

1. **Neon:** create/confirm project and database `tidewire_prod`; note the region; copy the **direct** and **pooled** connection strings.
2. **Resend:** API key, domain and DNS records (section 8) or the no-domain plan.
3. **Generate secrets** (section 4): `BETTER_AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `CRON_SECRET`. Keep them in your password manager.
4. **Vercel project:** `vercel link` (name `tidewire`, root directory `apps/web`, not connected to Git); confirm the settings in section 3.
5. **Set variables:** run `powershell -ExecutionPolicy Bypass -File .\scripts\set-vercel-env.ps1` from the repo root (add `-DryRun` first to validate without changing anything); it asks for the four values only you have, generates the three secrets, sets all eleven production variables (secrets as Sensitive) and shows the secrets once at the end. Or set them by hand in the dashboard (section 4). Then **`vercel env ls`** and tick off the names: `APP_URL`, `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `DATABASE_URL`, `CHAIN_ID`, `NEXT_PUBLIC_CHAIN_ID`, `EMAIL_TRANSPORT`, `RESEND_API_KEY`, `EMAIL_FROM`, `CRON_SECRET` (and `UPSTASH_REDIS_REST_URL`/`_TOKEN` if used). The names `LOCAL_PRODUCTION_CHECK`, `DEV_TEST_WALLET_ENABLED`, `GAS_DRIP_PRIVATE_KEY`, `TEST_DATABASE_URL`, `QIEDEX_*` must **not** be there.
6. **Migrate:** `node scripts/migrate-prod.mjs`, then `--apply`, then `--verify` (section 6).
7. **First deploy:** tell Claude Code "deploy" (it runs `vercel deploy --prod`, then the smoke test, and reports the URL, deployment id and result), or run `vercel deploy --prod` yourself.
8. **Smoke test:** `node scripts/smoke-prod.mjs https://YOUR-APP` (all PASS; the sync check needs step 10 or one manual call first).
9. **Push the repository** and add the GitHub secrets `APP_URL` and `CRON_SECRET`; run the **sync** workflow once by hand; the logs show `HTTP 200` and counts.
10. **Health:** open `https://YOUR-APP/api/health`: `database.reachable: true`, a recent `lastSuccessfulSyncAt`, `stale: false`.
11. **One real sign-up with email:** register with a real address, receive the verification email, verify, sign in; make yourself a platform admin (section 6) and send the test email (section 8).
12. **One real small payment on mainnet with QIE Wallet** (the founder signs it): create a 0.10 USD invoice, open its public link, pay in QUSDC. The checkout reaches "Payment received" on its own within seconds.
13. **Receipt check:** the receipt page shows "Verified on QIE" and the Transaction ID matches the explorer; `/api/health` shows a fresh sync and `lastRun` with a recent trigger.
14. Add the real address to `SUPPORT_EMAIL` in `apps/web/lib/brand.ts` (and `REPO_URL` if public), then redeploy.

## 11. What behaves differently on serverless

- **Cold starts:** the first request after idle takes longer (module load, the database wake-up). The database client waits up to 30 s for a suspended Neon compute.
- **Timeouts:** the heaviest function is `/api/internal/sync` (60 s limit, 35 s budget, and it answers before it starts). The status poll's sync is capped at 6 s and the response never waits longer. Inside the sync every step has a watchdog (budget + 3 s; the three closing writes 5 s): a read that never answers is abandoned, the lease is released and a failed run is recorded as `step_timeout:<step>` (visible as `lastError` in `/api/health`).
- **RPC endpoints (2 Dec 2026):** the chain client tries each endpoint ONCE (8 s timeout) in order and puts an endpoint that failed at the back for 60 s. On 2 Dec `rpc5mainnet` (first in the default order) and `rpc4mainnet` did not answer at all; with the old "2 retries x 10 s per endpoint, always from the first" setting every chain read took about 30 s, the sync hit the 60 s limit on every call and nothing was indexed from 1 Dec 18:35Z until the fix. Check an endpoint with a read-only `eth_blockNumber` POST.
- **No persistent file system:** nothing writes files; PDFs are rendered in memory; the hero photo is served from the CDN. Rate-limit counters are in memory per instance unless Upstash is configured.
- **Connection pooling:** each instance keeps a small Prisma pool (5). Use Neon's pooled host for `DATABASE_URL` so many instances share few real connections; migrations use the direct host.
- **RPC rate limits:** every sync costs a few RPC calls (head, logs, block times only for blocks with events). The status trigger is spaced to one per ~3 s overall. `QIE_RPC_URLS` fails over across QIE's five endpoints.
- **Logs:** Hobby keeps runtime logs for about an hour. Use `SyncRun` (shown in `/api/health` as `lastRun`, and in the table for the last 300 runs) to see what happened earlier.
- **After a response:** background work uses `after()`, which keeps the function alive for the sync; if Vercel ever cut it short, the lease expires by itself and the next call resumes from the saved cursor.

## 12. The live deployment (28 Nov 2026)

- **Live address:** https://tidewirepay.xyz (Vercel account `ucdynamic4-4307`, project `tidewire`, Hobby plan, function region `iad1`). Since 29 Nov 2026 the domain is registered at Vercel (Vercel DNS); `www.tidewirepay.xyz` and the old https://tidewire-pay.vercel.app permanently redirect to it (`LEGACY_REDIRECT_HOST`), and the old host still answers `/api/internal/sync`. DMARC is a `_dmarc` TXT record (`v=DMARC1; p=none;`) in Vercel DNS.
- **First production deployment:** `dpl_6vf2weSHoFJ6LbPCrW7JnVWciSzv` (`tidewire-atsjmsxnr-ucdynamic4-4307.vercel.app`), built and READY on the first attempt, aliased to the live address.
- `APP_URL` = `NEXT_PUBLIC_APP_URL` = `https://tidewirepay.xyz`. Email: since 28 Nov 2026 production sends through **Gmail SMTP** (`EMAIL_TRANSPORT=smtp`, `smtp.gmail.com:465`, sender `Tidewire <notificationtidewir@gmail.com>`, section 8a); the Resend variable `RESEND_API_KEY` was removed from production (its credential still has to be revoked at Resend if it is no longer wanted). `SUPPORT_EMAIL` in `apps/web/lib/brand.ts` is set, so the footer's "Report a problem" opens a mail window.

**The exact steps that worked, in order**
1. `vercel login` in the terminal (browser login), then `vercel whoami`.
2. `vercel link --yes --project tidewire` from the repo root (creates the project and `.vercel/`, git-ignored; no Git connection). In the dashboard (Settings > General): **Root Directory** `apps/web` with "Include source files outside of the Root Directory" on, and **Node.js** 24.x. The CLI deletes nothing, but it also writes a `.env.local` with a Vercel token: delete that file.
3. Put the two secrets only you have in the git-ignored `.env.vercel-secrets` (`DATABASE_URL`: Neon **pooled** string for the database `tidewire_prod`, no angle brackets; `RESEND_API_KEY`), then `powershell -ExecutionPolicy Bypass -File .\scripts\set-vercel-env.ps1 -DryRun`, then the same without `-DryRun`. It sets the 11 production variables (secrets as Sensitive) through stdin and shows the three generated secrets once: save them in the password manager (`CRON_SECRET` is needed again as a GitHub secret).
4. `vercel env ls production` shows exactly: APP_URL, NEXT_PUBLIC_APP_URL, CHAIN_ID, NEXT_PUBLIC_CHAIN_ID, DATABASE_URL, BETTER_AUTH_SECRET, DATA_ENCRYPTION_KEY, CRON_SECRET, EMAIL_TRANSPORT, RESEND_API_KEY, EMAIL_FROM (that was the first deployment; production now has `EMAIL_TRANSPORT=smtp` with SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM instead of `RESEND_API_KEY`).
5. `node scripts/migrate-prod.mjs`, then `--apply`, then `--verify` (the founder's step; production database `tidewire_prod`).
6. `vercel deploy --prod --yes` from the repo root.
7. `node scripts/smoke-prod.mjs https://tidewirepay.xyz`.

**Result of the first smoke test:** 24 of 25 checks passed. The one failure is "the payment sync is not stale": no sync has completed on production yet (`/api/health` shows `lastSuccessfulSyncAt: null`). It clears after the first successful run of the sync workflow (or the first signed-in page load). Everything else passed: the eight public pages, health 200 with the database reachable, a real 404, the CSP (no `unsafe-eval`, QIE hosts only), HSTS, nosniff, X-Frame-Options, Referrer-Policy, no `x-powered-by`, no source maps, `/app` redirects to `/login`, `/api/v1/me` 401 and `/api/internal/sync` 401 without the Bearer token.

**Things to know**
- The sign-in page is `/login` (200); `/sign-in` does not exist (404).
- `/favicon.ico` and `/favicon.png` return 404 (the app ships `/icon.svg` only); harmless noise in the logs.
- `/api/health` shows `commit: "dev"`: a CLI deploy does not carry a Git commit hash to Vercel.
- The deployment's own `*.vercel.app` URL has Vercel Authentication on; the live address above is public. Other aliases (for example `tidewire-phi.vercel.app`) can be removed in Settings > Domains.
- Hobby runtime logs are kept for about 30 minutes: `vercel logs --since 25m` shows console output; `vercel logs function-invocations --since 25m --json` shows every request with its status and duration. In the first minutes after the deploy there were no function errors; cold starts were about 0.4 s; the only non-2xx answers were the expected 401s and 404s.
- The sync workflow runs every **15 minutes** (`*/15 * * * *`). Worst case with nobody on the app: about 15 minutes (30 or more if GitHub skips runs). While someone is on the checkout page: 10 to 30 seconds. `/api/health` turns `stale` only after **45 minutes** without a good sync (`STALE_AFTER_MS` in `packages/core/src/sync/status.ts`), so a skipped or late GitHub run does not raise the flag.