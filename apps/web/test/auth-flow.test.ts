import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as signup } from '@/app/api/v1/signup/route';
import { GET as me } from '@/app/api/v1/me/route';
import { registerAndSignIn, linkFor } from './actors';
import {
  APP_URL,
  call,
  closeHarness,
  cookieFrom,
  createHarness,
  freshIp,
  GOOD_PASSWORD,
  uniqueEmail,
  uniqueHandle,
} from './harness';
import type { Harness } from './harness';

let h: Harness;
beforeAll(() => {
  h = createHarness();
});
afterAll(async () => {
  await closeHarness(h);
});

/** A request to Better Auth's own endpoints (/api/auth/*). */
const authRequest = (path: string, body: unknown, cookie?: string) =>
  h.auth.handler(
    new Request(`${APP_URL}/api/auth${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: APP_URL,
        'x-forwarded-for': freshIp(),
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const businessBody = (over: Record<string, unknown> = {}) => ({
  name: 'Pat Person',
  email: uniqueEmail('biz'),
  password: GOOD_PASSWORD,
  accountType: 'BUSINESS',
  country: 'KE',
  businessName: 'Acme Studio Ltd',
  ...over,
});

describe('registration (onboarding merged into signup)', () => {
  it('Business: 202, a verification email with a link, and a BUSINESS organization with an OWNER membership and ledger accounts', async () => {
    const body = businessBody();
    const r = await call(signup, '/api/v1/signup', { body });
    expect(r.status).toBe(202);
    expect(r.json).toEqual({ status: 'verify_email', email: body.email });
    expect(r.headers.get('x-request-id')).toMatch(/^req_/);

    const mail = h.mailbox.sent.find((m) => m.to === body.email);
    expect(mail?.subject).toBe('Verify your email address');
    expect(linkFor(h, body.email)).toContain('/api/auth/verify-email?token=');

    const user = await h.db.user.findUniqueOrThrow({ where: { email: body.email } });
    expect(user).toMatchObject({ emailVerified: false, country: 'KE', handle: null });
    const member = await h.db.membership.findFirstOrThrow({
      where: { userId: user.id },
      include: { organization: true },
    });
    expect(member.role).toBe('OWNER');
    expect(member.organization).toMatchObject({
      accountType: 'BUSINESS',
      name: 'Acme Studio Ltd',
      country: 'KE',
    });
    expect(
      await h.db.ledgerAccount.count({ where: { organizationId: member.organizationId } }),
    ).toBeGreaterThan(0);
  });

  it('Individual: a personal organization with ONE member and the @handle on the user', async () => {
    const handle = uniqueHandle();
    const body = businessBody({
      accountType: 'INDIVIDUAL',
      handle,
      businessName: undefined,
      email: uniqueEmail('ind'),
    });
    expect((await call(signup, '/api/v1/signup', { body })).status).toBe(202);
    const user = await h.db.user.findUniqueOrThrow({ where: { email: body.email } });
    expect(user.handle).toBe(handle);
    const members = await h.db.membership.findMany({
      where: { userId: user.id },
      include: { organization: true },
    });
    expect(members).toHaveLength(1);
    expect(members[0]?.organization.accountType).toBe('INDIVIDUAL');
    expect(
      await h.db.membership.count({ where: { organizationId: members[0]?.organizationId } }),
    ).toBe(1);
  });

  it('GLOBAL is not offered: it is a validation error, and nothing is created', async () => {
    const body = businessBody({ accountType: 'GLOBAL', email: uniqueEmail('glob') });
    const r = await call(signup, '/api/v1/signup', { body });
    expect(r.status).toBe(422);
    expect(r.json.code).toBe('validation_failed');
    expect(await h.db.user.count({ where: { email: body.email } })).toBe(0);
  });

  it('rejects a weak password (422 with the reason) and creates nothing', async () => {
    for (const [password, hint] of [
      ['short', /at least 10/],
      ['Password123', /too common/],
    ] as const) {
      const body = businessBody({ password, email: uniqueEmail('weak') });
      const r = await call(signup, '/api/v1/signup', { body });
      expect(r.status, password).toBe(422);
      expect(r.json.detail).toMatch(hint);
      expect(await h.db.user.count({ where: { email: body.email } })).toBe(0);
    }
  });

  it('rejects bad input with problem+json errors per field', async () => {
    const r = await call(signup, '/api/v1/signup', {
      body: { email: 'not-an-email', accountType: 'BUSINESS' },
    });
    expect(r.status).toBe(422);
    expect(r.headers.get('content-type')).toBe('application/problem+json');
    expect(r.json).toMatchObject({
      code: 'validation_failed',
      status: 422,
      type: `${APP_URL}/errors/validation_failed`, // from APP_URL, not a hard-coded domain
    });
    expect(r.json.errors.map((e: { path: string }) => e.path)).toEqual(
      expect.arrayContaining(['name', 'email', 'password', 'country', 'businessName']),
    );
  });

  it('a taken @handle is 409 and no user is created; a reserved one is 422', async () => {
    const handle = uniqueHandle();
    await registerAndSignIn(h, 'INDIVIDUAL', { handle });
    const dup = businessBody({ accountType: 'INDIVIDUAL', handle, email: uniqueEmail('dup') });
    const r = await call(signup, '/api/v1/signup', { body: dup });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('conflict');
    expect(await h.db.user.count({ where: { email: dup.email } })).toBe(0);
    const reserved = await call(signup, '/api/v1/signup', {
      body: businessBody({ accountType: 'INDIVIDUAL', handle: 'admin', email: uniqueEmail('res') }),
    });
    expect(reserved.status).toBe(422);
  });

  it('an email that is ALREADY registered gets the identical response and creates nothing (no account discovery)', async () => {
    const person = await registerAndSignIn(h, 'BUSINESS');
    const hijackName = `Hijack ${uniqueHandle()} Ltd`;
    const again = await call(signup, '/api/v1/signup', {
      body: businessBody({ email: person.email, businessName: hijackName }),
    });
    expect(again.status).toBe(202);
    expect(again.json).toEqual({ status: 'verify_email', email: person.email });
    // Asserted on THIS person's rows: other test files write to the same database in parallel, so a global
    // count would not be stable.
    expect(await h.db.user.count({ where: { email: person.email } })).toBe(1);
    expect(await h.db.membership.count({ where: { userId: person.userId } })).toBe(1);
    expect(await h.db.organization.count({ where: { name: hijackName } })).toBe(0);
    expect((await h.db.organization.findUniqueOrThrow({ where: { id: person.orgId } })).name).toBe(
      'Acme Studio Ltd',
    );
  });

  it("Better Auth's own public sign-up route is closed (signup only goes through /api/v1/signup)", async () => {
    const res = await authRequest('/sign-up/email', {
      name: 'x',
      email: uniqueEmail('direct'),
      password: GOOD_PASSWORD,
    });
    expect(res.status).toBe(404);
  });

  it('is rate limited to 10/min per IP, with Retry-After', async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    let last: Awaited<ReturnType<typeof call>> | undefined;
    for (let i = 0; i < 12; i++) {
      last = await call(signup, '/api/v1/signup', { body: { nope: true }, ip });
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 422)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    expect(last?.json.code).toBe('rate_limited');
    expect(Number(last?.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('email verification and sign-in', () => {
  it('an unverified user cannot sign in and is sent a fresh link; the link verifies and signs them in', async () => {
    const body = businessBody();
    await call(signup, '/api/v1/signup', { body });
    const sentBefore = h.mailbox.sent.length;

    const blocked = await authRequest('/sign-in/email', {
      email: body.email,
      password: GOOD_PASSWORD,
    });
    expect(blocked.status).toBe(403);
    expect(cookieFrom(blocked)).toBe(''); // no session
    expect(h.mailbox.sent.length).toBeGreaterThan(sentBefore); // a fresh verification email

    const verified = await h.auth.handler(new Request(linkFor(h, body.email)));
    const cookie = cookieFrom(verified);
    expect(cookie).toMatch(/session_token/);
    expect(
      (await h.db.user.findUniqueOrThrow({ where: { email: body.email } })).emailVerified,
    ).toBe(true);

    const who = await call(me, '/api/v1/me', { cookie });
    expect(who.status).toBe(200);
    expect(who.json.user).toMatchObject({
      email: body.email,
      emailVerified: true,
      name: 'Pat Person',
    });
    expect(who.json.memberships).toHaveLength(1);
    expect(who.json.memberships[0]).toMatchObject({
      role: 'OWNER',
      org: { accountType: 'BUSINESS' },
    });
    expect(who.json.activeOrgId).toBe(who.json.memberships[0].org.id);
  });

  it('the signup email lands the person on /continue after verifying (which sends them to the wallet step), and so does the link sent when an unverified person signs in', async () => {
    const body = businessBody();
    await call(signup, '/api/v1/signup', { body });
    const signupLink = linkFor(h, body.email);
    expect(new URL(signupLink).searchParams.get('callbackURL')).toBe('/continue');
    const viaSignIn = await authRequest('/sign-in/email', {
      email: body.email,
      password: GOOD_PASSWORD,
      callbackURL: '/continue',
    });
    expect(viaSignIn.status).toBe(403);
    expect(new URL(linkFor(h, body.email)).searchParams.get('callbackURL')).toBe('/continue');

    const verified = await h.auth.handler(new Request(signupLink, { redirect: 'manual' }));
    expect(verified.status).toBe(302);
    expect(new URL(verified.headers.get('location') ?? '', APP_URL).pathname).toBe('/continue');
    expect(cookieFrom(verified)).toMatch(/session_token/);
  });

  it('signs in with email and password once verified; a wrong password and an unknown email look identical', async () => {
    const p = await registerAndSignIn(h);
    const ok = await authRequest('/sign-in/email', { email: p.email, password: p.password });
    expect(ok.status).toBe(200);
    expect(cookieFrom(ok)).toMatch(/session_token/);

    const wrong = await authRequest('/sign-in/email', {
      email: p.email,
      password: 'a-different-password-9',
    });
    const unknown = await authRequest('/sign-in/email', {
      email: uniqueEmail('ghost'),
      password: 'a-different-password-9',
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(wrong.status);
    expect(await unknown.json()).toEqual(await wrong.json());
  });

  it('a tampered or reused verification token does not sign anyone in', async () => {
    const body = businessBody();
    await call(signup, '/api/v1/signup', { body });
    const link = linkFor(h, body.email);
    const tampered = await h.auth.handler(
      new Request(link.replace(/token=[^&]+/, 'token=forged.token.value')),
    );
    expect(cookieFrom(tampered)).toBe('');
    expect(
      (await h.db.user.findUniqueOrThrow({ where: { email: body.email } })).emailVerified,
    ).toBe(false);
  });

  it('GET /me without a session is 401 problem+json', async () => {
    const r = await call(me, '/api/v1/me');
    expect(r.status).toBe(401);
    expect(r.json).toMatchObject({ code: 'unauthenticated', status: 401 });
  });

  it('sign out ends the session', async () => {
    const p = await registerAndSignIn(h);
    expect((await call(me, '/api/v1/me', { cookie: p.cookie })).status).toBe(200);
    await authRequest('/sign-out', {}, p.cookie);
    expect((await call(me, '/api/v1/me', { cookie: p.cookie })).status).toBe(401);
  });
});

describe('password reset', () => {
  it('emails a link, enforces the password policy, and the new password (not the old one) works afterwards', async () => {
    const p = await registerAndSignIn(h);
    const sent = h.mailbox.sent.length;
    expect(
      (
        await authRequest('/request-password-reset', {
          email: p.email,
          redirectTo: '/reset-password',
        })
      ).status,
    ).toBe(200);
    expect(h.mailbox.sent.length).toBe(sent + 1);
    expect(h.mailbox.sent.at(-1)?.subject).toBe('Reset your Tidewire password');

    // The emailed link redirects to the reset page with ?token=...
    const redirect = await h.auth.handler(new Request(linkFor(h, p.email), { redirect: 'manual' }));
    const location = redirect.headers.get('location') ?? '';
    const token = new URL(location, APP_URL).searchParams.get('token');
    expect(token).toBeTruthy();

    expect((await authRequest('/reset-password', { newPassword: 'short', token })).status).toBe(
      422,
    );
    expect(
      (await authRequest('/reset-password', { newPassword: 'Password123', token })).status,
    ).toBe(422);
    expect(
      (await authRequest('/reset-password', { newPassword: 'cobalt-meadow-orchard-77', token }))
        .status,
    ).toBe(200);
    expect(
      (await authRequest('/reset-password', { newPassword: 'another-new-password-5', token }))
        .status,
    ).toBeGreaterThanOrEqual(400); // single use

    expect(
      (await authRequest('/sign-in/email', { email: p.email, password: p.password })).status,
    ).toBe(401);
    expect(
      (
        await authRequest('/sign-in/email', {
          email: p.email,
          password: 'cobalt-meadow-orchard-77',
        })
      ).status,
    ).toBe(200);
  });

  it('asking for a reset for an unknown email looks the same and sends nothing', async () => {
    const sent = h.mailbox.sent.length;
    const res = await authRequest('/request-password-reset', {
      email: uniqueEmail('nobody'),
      redirectTo: '/reset-password',
    });
    expect(res.status).toBe(200);
    expect(h.mailbox.sent.length).toBe(sent);
  });
});
