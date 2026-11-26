import { describe, expect, it, vi } from 'vitest';
import {
  consoleTransport,
  createTransport,
  memoryTransport,
  renderEmail,
  resendTransport,
  sendInvitationEmail,
  sendResetPasswordEmail,
  sendVerifyEmail,
} from './index';

const URL_ = 'http://localhost:3000/api/auth/verify-email?token=abc.def&callbackURL=%2Fonboarding';

describe('templates', () => {
  it('verify email: link in the button AND as plain text, greets by name, Tidewire tokens applied', async () => {
    const t = memoryTransport();
    const m = await sendVerifyEmail(t, 'pat@example.com', { name: 'Pat', url: URL_ });
    expect(t.sent).toHaveLength(1);
    expect(m).toMatchObject({ to: 'pat@example.com', subject: 'Verify your email address' });
    expect(m.html).toContain(`href="${URL_.replace(/&/g, '&amp;')}"`);
    expect(m.text).toContain('Hi Pat'); // (the HTML splits "Hi ", name and the rest with comment markers)
    expect(m.html).toContain('#17664C'); // brand-600 button
    expect(m.html).toContain('#E6E2DA'); // the divider uses the border token, not a default grey
    expect(m.text).toContain('token=abc.def');
    expect(m.text).toContain('Verify email');
  });

  it('reset password: states the one-hour life and that staff never ask for a password', async () => {
    const m = await sendResetPasswordEmail(memoryTransport(), 'pat@example.com', {
      name: 'Pat',
      url: 'http://x.test/reset?token=t',
    });
    expect(m.subject).toBe('Reset your Tidewire password');
    expect(m.text).toMatch(/one hour/);
    expect(m.text).toMatch(/never ask you for your password/);
    expect(m.text).toContain('token=t');
  });

  it('invitation (placeholder) renders with the org, role and a 7-day expiry', async () => {
    const m = await sendInvitationEmail(memoryTransport(), 'new@example.com', {
      inviterName: 'Olivia',
      organizationName: 'Acme Studio',
      role: 'FINANCE',
      url: 'http://x.test/invite?token=i',
    });
    expect(m.subject).toBe('You were invited to Acme Studio on Tidewire');
    expect(m.text).toContain('Acme Studio');
    expect(m.text).toMatch(/7 days/);
  });

  it('escapes user-controlled text (a name cannot inject markup)', async () => {
    const { html } = await renderEmail(
      (await import('./templates/verify-email')).VerifyEmail({
        name: '<script>alert(1)</script>',
        url: 'http://x.test',
      }),
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('never uses emojis or images (design rules)', async () => {
    const m = await sendVerifyEmail(memoryTransport(), 'a@b.test', {
      name: 'A',
      url: 'http://x.test',
    });
    expect(m.html).not.toMatch(/<img/i);
    expect(m.html).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('console transport (development)', () => {
  it('prints the recipient, subject and the plain-text body with the link', async () => {
    const lines: string[] = [];
    await sendVerifyEmail(
      consoleTransport((l) => lines.push(l)),
      'pat@example.com',
      { name: 'Pat', url: URL_ },
    );
    const out = lines.join('\n');
    expect(out).toContain('EMAIL (console transport: this is not sent anywhere)');
    expect(out).toContain('To:      pat@example.com');
    expect(out).toContain('Subject: Verify your email address');
    expect(out).toContain('token=abc.def');
  });
});

describe('resend transport (production)', () => {
  const message = { to: 'pat@example.com', subject: 'S', html: '<p>h</p>', text: 't' };

  it('POSTs to the Resend API with a bearer key and the right JSON body', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    await resendTransport({
      apiKey: 're_secret',
      from: 'Tidewire <no-reply@app.example.test>',
      fetch: fetchMock as never,
    }).send(message);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer re_secret');
    expect(JSON.parse(init.body as string)).toEqual({
      from: 'Tidewire <no-reply@app.example.test>',
      to: ['pat@example.com'],
      subject: 'S',
      html: '<p>h</p>',
      text: 't',
    });
  });

  it('a failure throws with the status but never the API key', async () => {
    const fetchMock = vi.fn(async () => new Response('forbidden re_secret', { status: 403 }));
    const send = resendTransport({
      apiKey: 're_secret',
      from: 'x',
      fetch: fetchMock as never,
    }).send(message);
    await expect(send).rejects.toThrow('HTTP 403');
    await expect(send).rejects.not.toThrow(/re_secret/);
  });
});

describe('createTransport', () => {
  it('console needs nothing; resend needs its key and sender', () => {
    expect(createTransport({ EMAIL_TRANSPORT: 'console' }).name).toBe('console');
    expect(
      createTransport({ EMAIL_TRANSPORT: 'resend', RESEND_API_KEY: 'k', EMAIL_FROM: 'a@b.test' })
        .name,
    ).toBe('resend');
    expect(() => createTransport({ EMAIL_TRANSPORT: 'resend' })).toThrow(
      /RESEND_API_KEY and EMAIL_FROM/,
    );
    expect(() => createTransport({ EMAIL_TRANSPORT: 'resend', RESEND_API_KEY: 'k' })).toThrow();
  });
});
