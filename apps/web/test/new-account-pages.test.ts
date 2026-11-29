import { getMe, listHistory, toProblem } from '@tidewire/core';
import { serviceCtx } from '@tidewire/core/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as sendCode } from '@/app/api/v1/auth/code/route';
import { GET as batches } from '@/app/api/v1/batches/route';
import { GET as dashboard } from '@/app/api/v1/dashboard/summary/route';
import { GET as history } from '@/app/api/v1/history/route';
import { GET as invoices } from '@/app/api/v1/invoices/route';
import { GET as links } from '@/app/api/v1/links/route';
import { GET as me } from '@/app/api/v1/me/route';
import { GET as payments } from '@/app/api/v1/payments/route';
import { GET as recipients } from '@/app/api/v1/recipients/route';
import { GET as wallets } from '@/app/api/v1/wallets/route';
import { loadWalletHome, toHistoryPageView } from '@/lib/api';
import { canLandOn, getHomePath, postAuthPath } from '@/lib/home-path';
import type { AccountTypeName } from '@/lib/home-path';
import { gate } from '@/lib/security/route-gate';
import { registerAndSignIn } from './actors';
import {
  APP_URL,
  call,
  closeHarness,
  cookieFrom,
  createHarness,
  freshIp,
  uniqueEmail,
} from './harness';
import type { Harness } from './harness';

/**
 * REGRESSION: a brand-new account (no wallet, no history, and at first no organization at all) must get a working page or a clean
 * redirect everywhere, never a 500, and the redirects must never bounce between pages. Two halves:
 *  1. the redirect graph (middleware gate + /continue + /start + the account-type checks) is walked for every kind of visitor;
 *  2. the data every page and endpoint loads is read for an EMPTY account of each kind, through the real routes and database.
 * The real-browser walk of every page is scripts/check-new-user.mjs.
 */

describe('redirects never loop (every kind of visitor, every app page)', () => {
  type Visitor =
    | { kind: 'anonymous' }
    | { kind: 'unverified' }
    | { kind: 'no-account' } // signed in with a verified email, account not chosen yet
    | { kind: 'account'; type: AccountTypeName };

  const PAGES = [
    '/home',
    '/send',
    '/send/handle',
    '/receive',
    '/receive/deposit',
    '/swap',
    '/app',
    '/app/history',
    '/app/payments',
    '/app/swap',
    '/onboarding',
    '/continue',
    '/start',
    '/login',
    '/register',
    '/verify-email',
  ];

  /**
   * One hop: what the request for `path` ends up as. This mirrors, in order, the middleware (lib/security/route-gate.ts), then the
   * server pages: /continue and /start (app/continue, app/start), and requireAccount (lib/server/require-session.ts) which sends
   * the wrong kind of account to its own home. Where a page renders, the answer is the same path.
   */
  function hop(v: Visitor, path: string): string {
    const decision = gate({
      pathname: path,
      hasSessionCookie: v.kind !== 'anonymous',
      cachedEmailVerified: v.kind === 'anonymous' ? undefined : v.kind !== 'unverified',
    });
    if (decision.action === 'redirect') return decision.location;
    if (v.kind === 'anonymous') return path; // public pages and /login
    if (v.kind === 'unverified') return path === '/verify-email' ? path : '/verify-email';
    const base = path.split('?')[0] as string;
    if (base === '/continue') {
      return v.kind === 'no-account' ? '/start' : postAuthPath({ accountType: v.type });
    }
    if (base === '/start') {
      return v.kind === 'no-account' ? '/start' : postAuthPath({ accountType: v.type });
    }
    if (v.kind === 'no-account') {
      // Every Individual and Business page (requireAccount) sends an account-less person to the setup step.
      const needsAccount = /^\/(home|send|receive|swap|app)(\/|$)/.test(base);
      return needsAccount ? '/start' : base;
    }
    // requireAccount: an account on the other kind's page goes to its own home.
    const individualPage =
      /^\/(home|send|receive|swap)(\/|$)/.test(base) || base === '/app/history';
    const businessPage = /^\/app(\/|$)/.test(base) && base !== '/app/history';
    if (individualPage && v.type !== 'INDIVIDUAL') return getHomePath({ accountType: v.type });
    if (businessPage && v.type === 'INDIVIDUAL') return getHomePath({ accountType: v.type });
    return base;
  }

  function settle(v: Visitor, start: string): string[] {
    const trail = [start];
    for (let i = 0; i < 6; i++) {
      const last = trail[trail.length - 1] as string;
      const next = hop(v, last);
      if (next === last) return trail;
      trail.push(next);
    }
    throw new Error(`redirect loop for ${JSON.stringify(v)}: ${trail.join(' -> ')}`);
  }

  const visitors: Visitor[] = [
    { kind: 'anonymous' },
    { kind: 'unverified' },
    { kind: 'no-account' },
    { kind: 'account', type: 'INDIVIDUAL' },
    { kind: 'account', type: 'BUSINESS' },
    { kind: 'account', type: 'GLOBAL' },
  ];

  it('every visitor ends on a page in at most three hops, never a cycle', () => {
    for (const v of visitors) {
      for (const page of PAGES) {
        const trail = settle(v, page);
        expect(
          trail.length,
          `${JSON.stringify(v)} ${page}: ${trail.join(' -> ')}`,
        ).toBeLessThanOrEqual(4);
      }
    }
  });

  it('a signed-in visitor never ends on /login, /register or /continue (the guest and router pages)', () => {
    for (const v of visitors.slice(2)) {
      for (const page of PAGES) {
        const end = (settle(v, page).at(-1) as string).split('?')[0] as string;
        expect(
          ['/login', '/register', '/continue'],
          `${JSON.stringify(v)} ${page} -> ${end}`,
        ).not.toContain(end);
      }
    }
  });

  it('an account-less person is routed to /start from every app page, and /start stays', () => {
    for (const page of [
      '/home',
      '/send',
      '/receive',
      '/swap',
      '/app',
      '/app/history',
      '/continue',
    ]) {
      expect(settle({ kind: 'no-account' }, page).at(-1), page).toBe('/start');
    }
  });

  it('every account type has a home it may land on (so "Go to home" and redirects always resolve)', () => {
    for (const type of ['INDIVIDUAL', 'BUSINESS', 'GLOBAL'] as const) {
      expect(canLandOn(type, getHomePath({ accountType: type }))).toBe(true);
    }
  });
});

describe('an empty account gets data, not a crash', () => {
  let h: Harness;
  beforeAll(() => {
    h = createHarness();
  });
  afterAll(async () => {
    await closeHarness(h);
  });

  it('a brand-new address (signed in, NO organization yet): the session endpoints answer, nothing is a 500', async () => {
    const email = uniqueEmail('fresh');
    await call(sendCode, '/api/v1/auth/code', { body: { email }, ip: freshIp() });
    const mail = [...h.mailbox.sent].reverse().find((m) => m.to === email);
    const code = /(\d{6})$/.exec(mail?.subject ?? '')?.[1] ?? '';
    const res = await h.auth.handler(
      new Request(`${APP_URL}/api/auth/sign-in/email-otp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: APP_URL,
          'x-forwarded-for': freshIp(),
        },
        body: JSON.stringify({ email, otp: code }),
      }),
    );
    const cookie = cookieFrom(res);
    expect(cookie).not.toBe('');
    const who = await call(me, '/api/v1/me', { cookie });
    expect(who.status).toBe(200);
    expect(who.json.memberships).toEqual([]);
    for (const [name, route, path] of [
      ['wallets', wallets, '/api/v1/wallets'],
      ['history', history, '/api/v1/history'],
      ['payments', payments, '/api/v1/payments'],
      ['recipients', recipients, '/api/v1/recipients'],
      ['invoices', invoices, '/api/v1/invoices'],
      ['links', links, '/api/v1/links'],
      ['batches', batches, '/api/v1/batches'],
      ['dashboard', dashboard, '/api/v1/dashboard/summary'],
    ] as const) {
      const r = await call(route as never, path, { cookie });
      expect(r.status, `${name} for an account-less person`).toBeLessThan(500);
      if (r.status >= 400) {
        // A clean, safe error: the short shape with a code, a message and a reference.
        expect(r.json.error, name).toMatchObject({
          code: expect.any(String),
          message: expect.any(String),
        });
        expect(r.json.error.ref).toMatch(/^[a-z0-9]{6}$/);
      }
    }
  });

  it('a new INDIVIDUAL with no wallet and no history: Home, Receive, Send and Swap load empty states', async () => {
    const person = await registerAndSignIn(h, 'INDIVIDUAL');
    const view = await getMe(h.db, person.userId, person.orgId);
    const active = view.memberships.find((m) => m.org.id === view.activeOrgId);
    expect(active).toBeDefined();
    const ctx = serviceCtx(
      {
        actor: { kind: 'user', userId: person.userId, role: active!.role, emailVerified: true },
        orgId: person.orgId,
      },
      h.db,
    );
    const wallet = await loadWalletHome(ctx); // what /home, /receive, /send and /swap read first
    expect(wallet.primary).toBeNull();
    expect(wallet.walletCount).toBe(0);
    const recent = toHistoryPageView(await listHistory(ctx, { filter: 'all', limit: 5 }));
    expect(recent.data).toEqual([]);
    const r = await call(history, '/api/v1/history', { cookie: person.cookie });
    expect(r.status).toBe(200);
    expect(r.json.data).toEqual([]);
    expect((await call(wallets, '/api/v1/wallets', { cookie: person.cookie })).status).toBe(200);
  });

  it('a new BUSINESS with no wallet and no data: every list the pages load is empty and 200', async () => {
    const person = await registerAndSignIn(h, 'BUSINESS');
    for (const [name, route, path] of [
      ['payments', payments, '/api/v1/payments'],
      ['recipients', recipients, '/api/v1/recipients'],
      ['invoices', invoices, '/api/v1/invoices'],
      ['links', links, '/api/v1/links'],
      ['batches', batches, '/api/v1/batches'],
      ['dashboard', dashboard, '/api/v1/dashboard/summary'],
      ['wallets', wallets, '/api/v1/wallets'],
    ] as const) {
      const r = await call(route as never, path, { cookie: person.cookie });
      expect(r.status, name).toBe(200);
    }
  });

  it('every error body has the short { error: { code, message, ref } } shape and leaks nothing', async () => {
    const r = await call(me, '/api/v1/me', {}); // no session
    expect(r.status).toBe(401);
    expect(r.json.error).toMatchObject({ code: 'unauthenticated', message: expect.any(String) });
    expect(r.json.error.ref).toMatch(/^[a-z0-9]{6}$/);
    // The long form stays for existing clients.
    expect(r.json).toMatchObject({
      code: 'unauthenticated',
      status: 401,
      requestId: expect.any(String),
    });
    const text = JSON.stringify(r.json);
    expect(text).not.toMatch(/postgres|prisma|stack|at .*\(|DATABASE_URL|BETTER_AUTH/i);
  });

  it('an unexpected failure becomes a safe 500 whose Ref is the start of the request id in the server log', () => {
    const id = 'req_ab12cd34ef56a7b8c9';
    const problem = toProblem(
      new Error('connection to postgresql://user:secret@host/db refused'),
      id,
      APP_URL,
    );
    expect(problem.status).toBe(500);
    expect(problem.body.error).toEqual({
      code: 'internal',
      message: 'Something went wrong. Ref: ab12cd',
      ref: 'ab12cd',
    });
    expect(problem.body.requestId).toBe(id);
    expect(JSON.stringify(problem.body)).not.toMatch(/postgres|secret|refused|stack/i);
  });
});
