import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET as handleAvailable } from '@/app/api/v1/handles/[handle]/available/route';
import { PATCH as patchMe, GET as me } from '@/app/api/v1/me/route';
import { POST as setActiveOrg } from '@/app/api/v1/me/active-org/route';
import { POST as createOrg } from '@/app/api/v1/orgs/route';
import { GET as getOrg, PATCH as patchOrg } from '@/app/api/v1/orgs/current/route';
import { POST as signupComplete } from '@/app/api/v1/signup/complete/route';
import { handler } from '@/lib/api';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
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
  uuid,
} from './harness';
import type { Harness } from './harness';

let h: Harness;
let owner: Person;
beforeAll(async () => {
  h = createHarness();
  owner = await registerAndSignIn(h, 'BUSINESS');
});
afterAll(async () => {
  await closeHarness(h);
});

/** A second person who is made a member of `orgId` with `role`, signed in; they pick the org with x-org-id. */
async function memberOf(orgId: string, role: 'ADMIN' | 'FINANCE' | 'VIEWER'): Promise<Person> {
  const p = await registerAndSignIn(h, 'BUSINESS');
  await h.db.membership.create({ data: { organizationId: orgId, userId: p.userId, role } });
  return p;
}
const asMember = (p: Person, orgId: string) => ({
  cookie: p.cookie,
  headers: { 'x-org-id': orgId },
});

describe.concurrent('GET /api/v1/handles/{handle}/available', () => {
  it('answers 200 for every case: free, taken, reserved and badly formed', async () => {
    const free = uniqueHandle();
    expect(
      (
        await call(handleAvailable, `/api/v1/handles/${free}/available`, {
          params: { handle: free },
        })
      ).json,
    ).toEqual({
      available: true,
      handle: free,
    });

    const taken = uniqueHandle();
    await registerAndSignIn(h, 'INDIVIDUAL', { handle: taken });
    const t = await call(handleAvailable, `/api/v1/handles/${taken}/available`, {
      params: { handle: taken },
    });
    expect(t.status).toBe(200);
    expect(t.json).toMatchObject({ available: false, reason: 'taken', handle: taken });

    const r = await call(handleAvailable, '/x', { params: { handle: '@Admin' } });
    expect(r.json).toMatchObject({ available: false, reason: 'reserved' });
    const f = await call(handleAvailable, '/x', { params: { handle: 'no spaces!' } });
    expect(f.json).toMatchObject({ available: false, reason: 'format' });
  });

  it('is case-insensitive and ignores a leading @', async () => {
    const taken = uniqueHandle();
    await registerAndSignIn(h, 'INDIVIDUAL', { handle: taken });
    const r = await call(handleAvailable, '/x', { params: { handle: `@${taken.toUpperCase()}` } });
    expect(r.json).toMatchObject({ available: false, reason: 'taken' });
  });

  it('is rate limited to 30/min per IP', async () => {
    const ip = freshIp();
    const results: number[] = [];
    for (let i = 0; i < 32; i++)
      results.push((await call(handleAvailable, '/x', { params: { handle: 'abc' }, ip })).status);
    expect(results.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(results.slice(30)).toEqual([429, 429]);
  });
});

describe.concurrent('GET and PATCH /api/v1/me', () => {
  it('PATCH changes the name only, and rejects unknown fields (no mass assignment) and bad names', async () => {
    const p = await registerAndSignIn(h);
    const ok = await call(patchMe, '/api/v1/me', {
      method: 'PATCH',
      body: { name: 'Renamed Person' },
      cookie: p.cookie,
    });
    expect(ok.status).toBe(200);
    expect(ok.json.user).toMatchObject({ name: 'Renamed Person', email: p.email });

    const sneaky = await call(patchMe, '/api/v1/me', {
      method: 'PATCH',
      body: { name: 'Fine Name', emailVerified: false, platformRole: 'PLATFORM_ADMIN' },
      cookie: p.cookie,
    });
    expect(sneaky.status).toBe(422);
    const user = await h.db.user.findUniqueOrThrow({ where: { id: p.userId } });
    expect(user).toMatchObject({ emailVerified: true, platformRole: 'USER' });

    expect(
      (await call(patchMe, '/x', { method: 'PATCH', body: { name: 'A' }, cookie: p.cookie }))
        .status,
    ).toBe(422);
    expect(
      (await call(patchMe, '/x', { method: 'PATCH', body: { name: 'Anonymous Person' } })).status,
    ).toBe(401);
  });

  it('POST /me/active-org switches between my organizations; an organization I do not belong to is 404', async () => {
    const p = await registerAndSignIn(h);
    const second = await call(createOrg, '/api/v1/orgs', {
      body: { name: 'Second Venture Ltd' },
      cookie: p.cookie,
      headers: { 'idempotency-key': uuid() },
    });
    expect(second.status).toBe(201);
    const switched = await call(setActiveOrg, '/api/v1/me/active-org', {
      body: { orgId: second.json.id },
      cookie: p.cookie,
    });
    expect(switched.status).toBe(200);
    expect(switched.json).toEqual({ activeOrgId: second.json.id });
    expect((await call(me, '/api/v1/me', { cookie: p.cookie })).json.activeOrgId).toBe(
      second.json.id,
    );
    expect((await call(getOrg, '/api/v1/orgs/current', { cookie: p.cookie })).json.name).toBe(
      'Second Venture Ltd',
    );

    const foreign = await call(setActiveOrg, '/x', {
      body: { orgId: owner.orgId },
      cookie: p.cookie,
    });
    expect(foreign.status).toBe(404);
    expect(foreign.json.code).toBe('not_found');
  });
});

describe.concurrent('POST /api/v1/orgs [I] (idempotent)', () => {
  it('creates a BUSINESS organization: 201, the caller is OWNER, ledger accounts exist', async () => {
    const p = await registerAndSignIn(h);
    const r = await call(createOrg, '/api/v1/orgs', {
      body: { name: 'Fresh Venture Ltd', country: 'GH' },
      cookie: p.cookie,
      headers: { 'idempotency-key': uuid() },
    });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({
      name: 'Fresh Venture Ltd',
      accountType: 'BUSINESS',
      country: 'GH',
      approvalThresholdUnits: null,
    });
    expect(
      await h.db.membership.findFirstOrThrow({
        where: { organizationId: r.json.id, userId: p.userId },
      }),
    ).toMatchObject({ role: 'OWNER' });
    expect(
      await h.db.ledgerAccount.count({ where: { organizationId: r.json.id } }),
    ).toBeGreaterThan(0);
    const mine = await call(me, '/api/v1/me', { cookie: p.cookie });
    expect(mine.json.memberships).toHaveLength(2);
  });

  it('the same key and body replays the stored response and creates nothing twice', async () => {
    const p = await registerAndSignIn(h);
    const key = uuid();
    const first = await call(createOrg, '/api/v1/orgs', {
      body: { name: 'Once Only Ltd' },
      cookie: p.cookie,
      headers: { 'idempotency-key': key },
    });
    const second = await call(createOrg, '/api/v1/orgs', {
      body: { name: 'Once Only Ltd' },
      cookie: p.cookie,
      headers: { 'idempotency-key': key },
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.json.id).toBe(first.json.id);
    expect(second.headers.get('idempotency-replayed')).toBe('true');
    expect(first.headers.get('idempotency-replayed')).toBeNull();
    expect(await h.db.membership.count({ where: { userId: p.userId } })).toBe(2);
  });

  it('the same key with a DIFFERENT body is 422 idempotency_key_reused', async () => {
    const p = await registerAndSignIn(h);
    const key = uuid();
    await call(createOrg, '/api/v1/orgs', {
      body: { name: 'First Name Ltd' },
      cookie: p.cookie,
      headers: { 'idempotency-key': key },
    });
    const clash = await call(createOrg, '/api/v1/orgs', {
      body: { name: 'Other Name Ltd' },
      cookie: p.cookie,
      headers: { 'idempotency-key': key },
    });
    expect(clash.status).toBe(422);
    expect(clash.json.code).toBe('idempotency_key_reused');
  });

  it('a missing or malformed Idempotency-Key is 422 and creates nothing', async () => {
    const p = await registerAndSignIn(h);
    const missing = await call(createOrg, '/x', { body: { name: 'No Key Ltd' }, cookie: p.cookie });
    expect(missing.status).toBe(422);
    expect(missing.json.detail).toMatch(/Idempotency-Key/);
    const bad = await call(createOrg, '/x', {
      body: { name: 'Bad Key Ltd' },
      cookie: p.cookie,
      headers: { 'idempotency-key': 'not-a-uuid' },
    });
    expect(bad.status).toBe(422);
    expect(await h.db.membership.count({ where: { userId: p.userId } })).toBe(1);
  });

  it('validates the body and requires a session', async () => {
    const p = await registerAndSignIn(h);
    const invalid = await call(createOrg, '/x', {
      body: { name: 'A' },
      cookie: p.cookie,
      headers: { 'idempotency-key': uuid() },
    });
    expect(invalid.status).toBe(422);
    const anon = await call(createOrg, '/x', {
      body: { name: 'Ghost Ltd' },
      headers: { 'idempotency-key': uuid() },
    });
    expect(anon.status).toBe(401);
  });
});

describe.concurrent('GET and PATCH /api/v1/orgs/current (roles and tenant isolation)', () => {
  it('every member can read it; OWNER and ADMIN can update (money as strings); FINANCE and VIEWER get 403 on update', async () => {
    const boss = await registerAndSignIn(h);
    const orgId = boss.orgId;
    const [admin, finance, viewer] = await Promise.all([
      memberOf(orgId, 'ADMIN'),
      memberOf(orgId, 'FINANCE'),
      memberOf(orgId, 'VIEWER'),
    ]);

    for (const who of [boss, admin, finance, viewer]) {
      const read = await call(
        getOrg,
        '/api/v1/orgs/current',
        who === boss ? { cookie: who.cookie } : asMember(who, orgId),
      );
      expect(read.status, who.email).toBe(200);
      expect(read.json.id).toBe(orgId);
    }

    const updated = await call(patchOrg, '/api/v1/orgs/current', {
      method: 'PATCH',
      body: { name: 'Renamed Co', approvalThreshold: '500.00', invoicePrefix: 'rn' },
      cookie: boss.cookie,
    });
    expect(updated.status).toBe(200);
    expect(updated.json).toMatchObject({
      name: 'Renamed Co',
      invoicePrefix: 'RN',
      approvalThresholdUnits: '500000000',
      approvalThresholdDisplay: '500.00',
    });
    expect(
      (
        await call(patchOrg, '/x', {
          method: 'PATCH',
          body: { approvalThreshold: null },
          ...asMember(admin, orgId),
        })
      ).json.approvalThresholdUnits,
    ).toBeNull();

    for (const who of [finance, viewer]) {
      const denied = await call(patchOrg, '/x', {
        method: 'PATCH',
        body: { name: 'Hacked' },
        ...asMember(who, orgId),
      });
      expect(denied.status, who.email).toBe(403);
      expect(denied.json.code).toBe('forbidden');
    }
    expect((await h.db.organization.findUniqueOrThrow({ where: { id: orgId } })).name).toBe(
      'Renamed Co',
    );
  });

  it('validates the patch: a zero or malformed threshold, an empty patch, unknown fields', async () => {
    const boss = await registerAndSignIn(h);
    for (const body of [
      { approvalThreshold: '0' },
      { approvalThreshold: 'abc' },
      {},
      { slug: 'taken-over' },
      { invoicePrefix: '!!' },
    ]) {
      const r = await call(patchOrg, '/x', { method: 'PATCH', body, cookie: boss.cookie });
      expect(r.status, JSON.stringify(body)).toBe(422);
    }
  });

  it("TENANT ISOLATION: another organization's id in x-org-id is 404 (never 403), and a stranger gets nothing", async () => {
    const a = await registerAndSignIn(h);
    const b = await registerAndSignIn(h);
    const probe = await call(getOrg, '/api/v1/orgs/current', {
      cookie: a.cookie,
      headers: { 'x-org-id': b.orgId },
    });
    expect(probe.status).toBe(404);
    expect(probe.json.code).toBe('not_found');
    const write = await call(patchOrg, '/x', {
      method: 'PATCH',
      body: { name: 'Taken Over' },
      cookie: a.cookie,
      headers: { 'x-org-id': b.orgId },
    });
    expect(write.status).toBe(404);
    expect((await h.db.organization.findUniqueOrThrow({ where: { id: b.orgId } })).name).toBe(
      'Acme Studio Ltd',
    );
    expect((await call(getOrg, '/api/v1/orgs/current')).status).toBe(401);
  });
});

describe.concurrent('POST /api/v1/signup/complete (recovery path)', () => {
  it('finishes setup for a signed-in user with no organization, and is idempotent', async () => {
    const email = uniqueEmail('orphan');
    await h.auth.api.signUpEmail({ body: { name: 'Orphan User', email, password: GOOD_PASSWORD } });
    await h.db.user.update({ where: { email }, data: { emailVerified: true } });
    const signIn = await h.auth.handler(
      new Request(`${APP_URL}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: APP_URL,
          'x-forwarded-for': freshIp(),
        },
        body: JSON.stringify({ email, password: GOOD_PASSWORD }),
      }),
    );
    const cookie = cookieFrom(signIn);
    expect(cookie).toMatch(/session_token/);
    expect((await call(me, '/api/v1/me', { cookie })).json.memberships).toEqual([]);

    const body = {
      accountType: 'INDIVIDUAL',
      country: 'RW',
      handle: uniqueHandle(),
      name: 'Orphan Fixed',
    };
    const first = await call(signupComplete, '/api/v1/signup/complete', { body, cookie });
    expect(first.status).toBe(201);
    expect(first.json).toMatchObject({
      created: true,
      organization: { accountType: 'INDIVIDUAL' },
    });
    const again = await call(signupComplete, '/x', { body, cookie });
    expect(again.status).toBe(200);
    expect(again.json.created).toBe(false);
    expect(again.json.organization.id).toBe(first.json.organization.id);
    expect((await call(me, '/x', { cookie })).json.user).toMatchObject({
      name: 'Orphan Fixed',
      handle: body.handle,
    });
  });

  it('requires a session and validates the body', async () => {
    expect(
      (
        await call(signupComplete, '/x', {
          body: { accountType: 'BUSINESS', country: 'US', businessName: 'Anon Co' },
        })
      ).status,
    ).toBe(401);
    const p = await registerAndSignIn(h);
    expect(
      (await call(signupComplete, '/x', { body: { accountType: 'GLOBAL' }, cookie: p.cookie }))
        .status,
    ).toBe(422);
  });
});

describe.concurrent('toolkit: CSRF, verified-email gate, request ids', () => {
  it('a mutation from another origin is 403 before anything runs; the same call from this origin works', async () => {
    const p = await registerAndSignIn(h);
    const evil = await call(patchMe, '/x', {
      method: 'PATCH',
      body: { name: 'Mallory Evil' },
      cookie: p.cookie,
      origin: 'https://evil.test',
    });
    expect(evil.status).toBe(403);
    expect(evil.json.detail).toMatch(/Cross-site/);
    expect((await h.db.user.findUniqueOrThrow({ where: { id: p.userId } })).name).toBe(
      'Pat Person',
    );
    expect(
      (
        await call(patchMe, '/x', {
          method: 'PATCH',
          body: { name: 'Honest Person' },
          cookie: p.cookie,
        })
      ).status,
    ).toBe(200);
    // reading is not a mutation, so a cross-origin GET is not blocked by this check (cookies are SameSite=Lax anyway)
    expect((await call(me, '/x', { cookie: p.cookie, origin: 'https://evil.test' })).status).toBe(
      200,
    );
  });

  it('a user whose email is NOT verified is refused (403 email_not_verified) by every handler except /me', async () => {
    const p = await registerAndSignIn(h);
    await h.db.user.update({ where: { id: p.userId }, data: { emailVerified: false } }); // read from the database each time
    const org = await call(getOrg, '/x', { cookie: p.cookie });
    expect(org.status).toBe(403);
    expect(org.json.code).toBe('email_not_verified');
    expect(
      (
        await call(patchMe, '/x', {
          method: 'PATCH',
          body: { name: 'Still Blocked' },
          cookie: p.cookie,
        })
      ).json.code,
    ).toBe('email_not_verified');
    expect(
      (
        await call(createOrg, '/x', {
          body: { name: 'Blocked Ltd' },
          cookie: p.cookie,
          headers: { 'idempotency-key': uuid() },
        })
      ).json.code,
    ).toBe('email_not_verified');
    const mine = await call(me, '/x', { cookie: p.cookie }); // the verify-email page needs to know who they are
    expect(mine.status).toBe(200);
    expect(mine.json.user.emailVerified).toBe(false);
  });

  it('every response, success or error, carries a unique x-request-id, and errors repeat it in the body', async () => {
    const ok = await call(me, '/x', { cookie: owner.cookie });
    const bad = await call(me, '/x');
    const a = ok.headers.get('x-request-id');
    const b = bad.headers.get('x-request-id');
    expect(a).toMatch(/^req_[0-9a-f]{18}$/);
    expect(b).not.toBe(a);
    expect(bad.json.requestId).toBe(b);
    expect(ok.headers.get('cache-control')).toBe('no-store');
  });

  it('malformed JSON and an oversized body are 422, not a crash', async () => {
    const req = new Request(`${APP_URL}/api/v1/me`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        origin: APP_URL,
        cookie: owner.cookie,
        'x-forwarded-for': freshIp(),
      },
      body: '{not json',
    });
    const res = await patchMe(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe('validation_failed');
    const big = await call(patchMe, '/x', {
      method: 'PATCH',
      body: { name: 'x'.repeat(70_000) },
      cookie: owner.cookie,
    });
    expect(big.status).toBe(422);
  });

  it('an unexpected server error becomes a generic 500 that leaks nothing, and is logged with its request id', async () => {
    const boom = handler({
      name: 'test.boom',
      auth: 'public',
      async run() {
        throw new Error(
          'connection to postgres://user:secretpw@db.neon.tech/prod failed: select * from "User"',
        );
      },
    });
    const r = await call(boom, '/x');
    expect(r.status).toBe(500);
    expect(r.json).toMatchObject({ code: 'internal', status: 500 });
    expect(JSON.stringify(r.json)).not.toMatch(/postgres|secretpw|select|neon|User/i);
    const line = h.logs.find((l) => l.includes(r.json.requestId));
    expect(line).toBeDefined();
    expect(line).not.toMatch(/secretpw/); // the connection string is redacted even in the server log
    expect(line).toContain('<url>');
  });
});
