/* eslint-disable @typescript-eslint/no-explicit-any -- the helpers read loosely typed JSON from the real responses */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as sendCode } from '@/app/api/v1/auth/code/route';
import { GET as me } from '@/app/api/v1/me/route';
import { POST as completeSignup } from '@/app/api/v1/signup/complete/route';
import { registerAndSignIn } from './actors';
import {
  APP_URL,
  call,
  closeHarness,
  cookieFrom,
  createHarness,
  freshIp,
  uniqueEmail,
  uniqueHandle,
} from './harness';
import type { Harness } from './harness';

/** Sign in with an emailed code: the server side, through the real routes, session and database. */

let h: Harness;
beforeAll(() => {
  h = createHarness();
});
afterAll(async () => {
  await closeHarness(h);
});

const CODE_SUBJECT = /^Your Tidewire code: (\d{6})$/;
const mailTo = (email: string) => h.mailbox.sent.filter((m) => m.to === email);
const lastCode = (email: string): string => {
  const mail = [...mailTo(email)].reverse().find((m) => CODE_SUBJECT.test(m.subject));
  if (!mail) throw new Error(`no code was emailed to ${email}`);
  return (CODE_SUBJECT.exec(mail.subject) as RegExpExecArray)[1] as string;
};
const request = (email: string, ip = freshIp()) =>
  call(sendCode, '/api/v1/auth/code', { body: { email }, ip });
/** POST /api/auth/sign-in/email-otp, the call the browser makes with the code. */
async function verify(email: string, otp: string) {
  const res = await h.auth.handler(
    new Request(`${APP_URL}/api/auth/sign-in/email-otp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: APP_URL,
        'x-forwarded-for': freshIp(),
      },
      body: JSON.stringify({ email, otp }),
    }),
  );
  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  return { status: res.status, json, cookie: cookieFrom(res) };
}
const meOf = (cookie: string) => call(me, '/api/v1/me', { cookie });

describe('requesting a code', () => {
  it('emails a six-digit code: subject "Your Tidewire code: ######", short text, no link, no image', async () => {
    const email = uniqueEmail('code');
    const r = await request(email);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ status: 'sent' });
    expect(mailTo(email)).toHaveLength(1);
    const mail = mailTo(email)[0] as { subject: string; text: string; html: string };
    expect(mail.subject).toMatch(CODE_SUBJECT);
    const code = lastCode(email);
    expect(mail.text).toContain(`Your Tidewire code is ${code}`);
    expect(mail.text).toContain('It expires in 10 minutes.');
    expect(mail.text).toContain("If you didn't request this, ignore this email.");
    for (const part of [mail.text, mail.html]) expect(part).not.toMatch(/https?:\/\//);
    expect(mail.html).not.toMatch(/<a[\s>]|<img/i);
  });

  it('answers the SAME for a registered address and an unknown one (no account discovery)', async () => {
    const person = await registerAndSignIn(h, 'BUSINESS');
    const known = await request(person.email);
    const unknown = await request(uniqueEmail('nobody'));
    expect(known.status).toBe(unknown.status);
    expect(known.json).toEqual(unknown.json);
    expect(known.headers.get('content-type')).toBe(unknown.headers.get('content-type'));
    expect(mailTo(person.email).some((m) => CODE_SUBJECT.test(m.subject))).toBe(true);
  });

  it('is case-insensitive and trims the address', async () => {
    const base = uniqueEmail('Mixed');
    await request(`  ${base.toUpperCase()}  `);
    expect(mailTo(base.toLowerCase()).filter((m) => CODE_SUBJECT.test(m.subject))).toHaveLength(1);
  });

  it('rejects a malformed address and unknown fields (422), and the plugin’s own public sender is closed', async () => {
    for (const body of [
      { email: 'not-an-email' },
      { email: '' },
      {},
      { email: uniqueEmail(), extra: 1 },
    ]) {
      expect(
        (await call(sendCode, '/api/v1/auth/code', { body })).status,
        JSON.stringify(body),
      ).toBe(422);
    }
    const direct = await h.auth.handler(
      new Request(`${APP_URL}/api/auth/email-otp/send-verification-otp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: APP_URL },
        body: JSON.stringify({ email: uniqueEmail(), type: 'sign-in' }),
      }),
    );
    expect(direct.status).toBe(404);
  });

  it('stores the code HASHED: the database never holds the digits that were emailed', async () => {
    const email = uniqueEmail('hash');
    await request(email);
    const code = lastCode(email);
    const rows = await h.db.verification.findMany({ where: { identifier: { contains: email } } });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.value.startsWith(code)).toBe(false);
    expect(rows.some((r) => r.value.includes(code))).toBe(false);
  });
});

describe('verifying a code', () => {
  it('a NEW address: the code signs them in with no account yet; one short setup step creates it (Individual)', async () => {
    const email = uniqueEmail('newind');
    await request(email);
    const signedIn = await verify(email, lastCode(email));
    expect(signedIn.status).toBe(200);
    expect(signedIn.cookie).not.toBe('');
    expect(signedIn.json?.user?.email).toBe(email);
    const before = await meOf(signedIn.cookie);
    expect(before.status).toBe(200);
    expect(before.json.memberships).toEqual([]); // signed in, no account yet: the app sends them to /start

    const handle = uniqueHandle();
    const done = await call(completeSignup, '/api/v1/signup/complete', {
      cookie: signedIn.cookie,
      body: { accountType: 'INDIVIDUAL', name: 'Nia New', handle },
    });
    expect(done.status).toBe(201);
    const after = await meOf(signedIn.cookie);
    expect(after.json.user).toMatchObject({ name: 'Nia New', handle });
    expect(after.json.memberships).toHaveLength(1);
    expect(after.json.memberships[0].org.accountType).toBe('INDIVIDUAL');
  });

  it('a NEW address can set up a Business instead (name and business name, no country asked)', async () => {
    const email = uniqueEmail('newbiz');
    await request(email);
    const { cookie } = await verify(email, lastCode(email));
    const done = await call(completeSignup, '/api/v1/signup/complete', {
      cookie,
      body: { accountType: 'BUSINESS', name: 'Biz Owner', businessName: 'Biz Owner Ltd' },
    });
    expect(done.status).toBe(201);
    const after = await meOf(cookie);
    expect(after.json.memberships[0].org).toMatchObject({
      accountType: 'BUSINESS',
      name: 'Biz Owner Ltd',
    });
  });

  it('a RETURNING address: the code signs them straight in to their existing account, nothing more to do', async () => {
    const email = uniqueEmail('again');
    await request(email);
    const first = await verify(email, lastCode(email));
    await call(completeSignup, '/api/v1/signup/complete', {
      cookie: first.cookie,
      body: { accountType: 'INDIVIDUAL', name: 'Ray Return', handle: uniqueHandle() },
    });
    // later, from another browser
    await request(email);
    const second = await verify(email, lastCode(email));
    expect(second.status).toBe(200);
    const view = await meOf(second.cookie);
    expect(view.json.memberships).toHaveLength(1);
    expect(view.json.user.name).toBe('Ray Return');
  });

  it('an existing PASSWORD account can use a code too (nothing breaks for it)', async () => {
    const person = await registerAndSignIn(h, 'BUSINESS');
    await request(person.email);
    const r = await verify(person.email, lastCode(person.email));
    expect(r.status).toBe(200);
    const view = await meOf(r.cookie);
    expect(view.json.memberships[0].org.id).toBe(person.orgId);
  });

  it('a wrong code is refused with INVALID_OTP and signs nobody in', async () => {
    const email = uniqueEmail('wrong');
    await request(email);
    const real = lastCode(email);
    const wrong = real === '000000' ? '111111' : '000000';
    const r = await verify(email, wrong);
    expect(r.status).toBe(400);
    expect(r.json?.code).toBe('INVALID_OTP');
    expect(r.cookie).toBe('');
    // the real one still works afterwards (one miss does not burn the code)
    expect((await verify(email, real)).status).toBe(200);
  });

  it('after 5 wrong tries the code is locked, even for the right digits (TOO_MANY_ATTEMPTS)', async () => {
    const email = uniqueEmail('locked');
    await request(email);
    const real = lastCode(email);
    const wrong = real === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await verify(email, wrong)).json?.code).toBe('INVALID_OTP');
    const sixth = await verify(email, wrong);
    expect(sixth.json?.code).toBe('TOO_MANY_ATTEMPTS');
    const right = await verify(email, real);
    expect(right.status).toBe(400);
    expect(right.cookie).toBe('');
  });

  it('a code works ONCE', async () => {
    const email = uniqueEmail('once');
    await request(email);
    const code = lastCode(email);
    expect((await verify(email, code)).status).toBe(200);
    const again = await verify(email, code);
    expect(again.status).toBe(400);
    expect(again.cookie).toBe('');
  });

  it('an expired code is refused with OTP_EXPIRED', async () => {
    const email = uniqueEmail('expired');
    await request(email);
    const code = lastCode(email);
    // Ten minutes is the lifetime; push the stored expiry into the past, as time passing would.
    const past = new Date(Date.now() - 60_000);
    await h.db.verification.updateMany({
      where: { identifier: { contains: email } },
      data: { expiresAt: past },
    });
    const r = await verify(email, code);
    expect(r.status).toBe(400);
    expect(r.json?.code).toBe('OTP_EXPIRED');
    expect(r.cookie).toBe('');
  });

  it('the code lives for 10 minutes', async () => {
    const email = uniqueEmail('life');
    const before = Date.now();
    await request(email);
    const row = await h.db.verification.findFirstOrThrow({
      where: { identifier: { contains: email } },
    });
    const minutes = (row.expiresAt.getTime() - before) / 60_000;
    expect(minutes).toBeGreaterThan(9.5);
    expect(minutes).toBeLessThan(10.5);
  });

  it('"Resend code": a new code replaces the old one, and only the newest works', async () => {
    const email = uniqueEmail('resend');
    await request(email);
    const first = lastCode(email);
    await request(email);
    const second = lastCode(email);
    expect(mailTo(email).filter((m) => CODE_SUBJECT.test(m.subject))).toHaveLength(2);
    if (first !== second) {
      expect((await verify(email, first)).status).toBe(400);
    }
    expect((await verify(email, second)).status).toBe(200);
  });
});

describe('limits on sending', () => {
  it('5 codes per email per hour; the 6th is refused with a clear message, and it is allowed again after the hour', async () => {
    const email = uniqueEmail('five');
    for (let i = 0; i < 5; i++) expect((await request(email)).status, `request ${i + 1}`).toBe(200);
    const sixth = await request(email);
    expect(sixth.status).toBe(429);
    expect(sixth.json.detail).toMatch(
      /Too many codes were requested for this email\. Try again in \d+ minutes\./,
    );
    expect(mailTo(email)).toHaveLength(5); // the refused one sent nothing
    h.clock.advance(3601 * 1000);
    expect((await request(email)).status).toBe(200);
  });

  it('the limit is per address: another email is not affected', async () => {
    const a = uniqueEmail('lim-a');
    for (let i = 0; i < 6; i++) await request(a);
    expect((await request(uniqueEmail('lim-b'))).status).toBe(200);
  });

  it('20 codes per IP per hour; the 21st is refused with a clear message, a different IP is fine', async () => {
    const ip = '203.0.113.77';
    for (let i = 0; i < 20; i++)
      expect((await request(uniqueEmail('ip'), ip)).status, `request ${i + 1}`).toBe(200);
    const blocked = await request(uniqueEmail('ip'), ip);
    expect(blocked.status).toBe(429);
    expect(blocked.json.detail).toBe(
      'Too many codes were requested from this network. Try again in an hour.',
    );
    expect((await request(uniqueEmail('ip'), '203.0.113.78')).status).toBe(200);
  });

  it('a refusal looks the same for a registered address and an unknown one', async () => {
    const person = await registerAndSignIn(h, 'BUSINESS');
    const unknown = uniqueEmail('limunknown');
    for (let i = 0; i < 5; i++) {
      await request(person.email);
      await request(unknown);
    }
    const a = await request(person.email);
    const b = await request(unknown);
    expect(a.status).toBe(429);
    expect(b.status).toBe(429);
    expect(a.json.detail).toBe(b.json.detail);
  });
});
