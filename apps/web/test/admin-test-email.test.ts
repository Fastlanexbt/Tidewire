import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as testEmail } from '@/app/api/v1/admin/test-email/route';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import { call, closeHarness, createHarness } from './harness';
import type { Harness } from './harness';

/**
 * POST /api/v1/admin/test-email: after a deployment the founder sends ONE test email to their OWN address. It is not
 * public: signed in, email verified and PLATFORM_ADMIN, no input, rate-limited, no token or link in the email.
 */

let h: Harness;
let admin: Person;
let ordinary: Person;
beforeAll(async () => {
  h = createHarness();
  admin = await registerAndSignIn(h);
  ordinary = await registerAndSignIn(h);
  await h.db.user.update({ where: { id: admin.userId }, data: { platformRole: 'PLATFORM_ADMIN' } });
});
afterAll(() => closeHarness(h));

const post = (cookie?: string, ip?: string) =>
  call(testEmail, '/api/v1/admin/test-email', { method: 'POST', cookie, ip });

describe('POST /api/v1/admin/test-email', () => {
  it('is not public: anonymous is 401', async () => {
    expect((await post()).status).toBe(401);
  });

  it('an ordinary signed-in user is 403 and nothing is sent', async () => {
    const before = h.mailbox.sent.length;
    expect((await post(ordinary.cookie)).status).toBe(403);
    expect(h.mailbox.sent.length).toBe(before);
  });

  it('a platform admin gets one email at their OWN address, with no link and no token', async () => {
    const before = h.mailbox.sent.length;
    const r = await post(admin.cookie);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ sent: true, transport: 'memory' });
    const sent = h.mailbox.sent.slice(before);
    expect(sent).toHaveLength(1);
    const mail = sent[0]!;
    expect(mail.to).toBe(admin.email);
    expect(mail.subject).toBe('Tidewire test email');
    expect(mail.text.length).toBeGreaterThan(20); // a plain-text part
    expect(mail.html).toContain('Email delivery works');
    // The only address in it is the app's own, as text: no clickable link, no token.
    expect(mail.html).not.toMatch(/href=/i);
    expect(`${mail.text} ${mail.html}`).not.toMatch(/[?&]token=|\/api\/auth|callbackURL/i);
  });

  it('takes no recipient: a body cannot redirect it to someone else', async () => {
    const before = h.mailbox.sent.length;
    const r = await call(testEmail, '/api/v1/admin/test-email', {
      method: 'POST',
      cookie: admin.cookie,
      body: { to: 'victim@example.test' },
    });
    expect(r.status).toBe(200);
    const mail = h.mailbox.sent.slice(before)[0]!;
    expect(mail.to).toBe(admin.email);
  });

  it('is limited to 3 per 5 minutes per user', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await post(admin.cookie)).status);
    expect(statuses).toContain(429);
  });

  it('a provider failure is a 502 that says nothing about the provider', async () => {
    const failing = createHarness({
      mailer: {
        name: 'resend',
        send: async () => {
          throw new Error('Resend rejected the email (HTTP 403) for key re_secret_value');
        },
      },
    });
    try {
      const person = await registerAndSignIn(failing);
      await failing.db.user.update({
        where: { id: person.userId },
        data: { platformRole: 'PLATFORM_ADMIN' },
      });
      const r = await post(person.cookie);
      expect(r.status).toBe(502);
      expect(r.json.sent).toBe(false);
      expect(JSON.stringify(r.json)).not.toMatch(/re_secret|403|rejected/i);
    } finally {
      await closeHarness(failing);
    }
  });
});
