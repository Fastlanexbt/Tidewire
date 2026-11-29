import { describe, expect, it, vi } from 'vitest';
import {
  consoleTransport,
  createTransport,
  memoryTransport,
  renderEmail,
  resendTransport,
  sendInvitationEmail,
  sendResetPasswordEmail,
  sendTestEmail,
  sendVerifyEmail,
  smtpTransport,
} from './index';
import type { SmtpClient } from './index';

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
      log: () => undefined,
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

  it('logs the message id Resend returns, and nothing else about the email (no address, subject, body or key)', async () => {
    const lines: string[] = [];
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ id: 'msg_123' }), { status: 200 }),
    );
    await resendTransport({
      apiKey: 're_secret',
      from: 'Tidewire <no-reply@app.example.test>',
      fetch: fetchMock as never,
      log: (line) => lines.push(line),
    }).send(message);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      msg: 'email.sent',
      transport: 'resend',
      id: 'msg_123',
    });
    for (const secret of ['re_secret', 'pat@example.com', '<p>h</p>']) {
      expect(lines[0]).not.toContain(secret);
    }
  });

  it('logs a null id (and still succeeds) when Resend answers without a readable body', async () => {
    const lines: string[] = [];
    const fetchMock = vi.fn(async () => new Response('not json', { status: 200 }));
    await resendTransport({
      apiKey: 'k',
      from: 'x',
      fetch: fetchMock as never,
      log: (l) => lines.push(l),
    }).send(message);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ msg: 'email.sent', id: null });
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

describe('smtp transport (production, for example Gmail)', () => {
  const PASSWORD = 'abcd efgh ijkl mnop'; // a fake app password, shown by Google in groups of four
  function fakeClient(over: Partial<SmtpClient> = {}) {
    const sent: Parameters<SmtpClient['sendMail']>[0][] = [];
    const settings: Record<string, unknown>[] = [];
    const client: SmtpClient = {
      sendMail: async (m) => void sent.push(m),
      verify: async () => undefined,
      ...over,
    };
    return {
      sent,
      settings,
      createClient: (s: Record<string, unknown>) => (settings.push(s), client),
    };
  }
  const base = {
    host: 'smtp.gmail.com',
    port: 465,
    user: 'sender@gmail.test',
    password: PASSWORD,
    from: 'Tidewire <sender@gmail.test>',
  };

  it('sends from the configured address, with the HTML and the plain-text part', async () => {
    const f = fakeClient();
    const transport = smtpTransport({ ...base, createClient: f.createClient });
    await sendTestEmail(transport, 'me@example.test', {
      transport: 'smtp',
      appUrl: 'https://app.example.test',
      sentAt: 'now',
    });
    expect(transport.name).toBe('smtp');
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({
      from: 'Tidewire <sender@gmail.test>',
      to: 'me@example.test',
      subject: 'Tidewire test email',
    });
    expect(f.sent[0]?.html).toContain('Email delivery works');
    expect(f.sent[0]?.text.length).toBeGreaterThan(20);
  });

  it('port 465 is implicit TLS, another port is not; the connection never hangs forever', () => {
    const f = fakeClient();
    smtpTransport({ ...base, createClient: f.createClient });
    smtpTransport({ ...base, port: 587, createClient: f.createClient });
    expect(f.settings.map((s) => s.secure)).toEqual([true, false]);
    expect(f.settings[0]).toMatchObject({ host: 'smtp.gmail.com', port: 465 });
    expect(Number(f.settings[0]?.socketTimeout)).toBeGreaterThan(0);
  });

  it('a Gmail app password loses the spaces Google shows in it; another server gets it unchanged', () => {
    const f = fakeClient();
    smtpTransport({ ...base, createClient: f.createClient });
    smtpTransport({ ...base, host: 'smtp.example.test', createClient: f.createClient });
    expect((f.settings[0]?.auth as { pass: string }).pass).toBe('abcdefghijklmnop');
    expect((f.settings[1]?.auth as { pass: string }).pass).toBe(PASSWORD);
  });

  it('a failure names the step and reply code, never the login or the password', async () => {
    const failing = fakeClient({
      sendMail: async () => {
        throw Object.assign(new Error(`Invalid login for ${base.user} with ${PASSWORD}`), {
          code: 'EAUTH',
          responseCode: 535,
        });
      },
      verify: async () => {
        throw Object.assign(new Error(`535 bad credentials ${PASSWORD}`), {
          code: 'EAUTH',
          responseCode: 535,
        });
      },
    });
    const transport = smtpTransport({ ...base, createClient: failing.createClient });
    const sendError = await transport
      .send({ to: 'a@b.test', subject: 's', html: 'h', text: 't' })
      .catch((e: Error) => e);
    expect(sendError).toBeInstanceOf(Error);
    expect((sendError as Error).message).toContain('EAUTH');
    expect((sendError as Error).message).toContain('535');
    const verifyError = await transport.verify?.().catch((e: Error) => e);
    for (const e of [sendError, verifyError] as Error[]) {
      expect(e.message).not.toContain(PASSWORD);
      expect(e.message).not.toContain('abcdefghijklmnop');
      expect(e.message).not.toContain(base.user);
    }
  });

  it('verify() succeeds when the login works and sends nothing', async () => {
    const f = fakeClient();
    const transport = smtpTransport({ ...base, createClient: f.createClient });
    await expect(transport.verify?.()).resolves.toBeUndefined();
    expect(f.sent).toHaveLength(0);
  });
});

describe('createTransport', () => {
  it('smtp needs host, port, user, password and sender', () => {
    const smtp = {
      EMAIL_TRANSPORT: 'smtp',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: 465,
      SMTP_USER: 'a@gmail.test',
      SMTP_PASSWORD: 'p',
      EMAIL_FROM: 'Tidewire <a@gmail.test>',
    } as const;
    expect(createTransport(smtp).name).toBe('smtp');
    for (const missing of [
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_USER',
      'SMTP_PASSWORD',
      'EMAIL_FROM',
    ] as const) {
      const { [missing]: _omit, ...rest } = smtp;
      void _omit;
      expect(() => createTransport(rest), missing).toThrow(/EMAIL_TRANSPORT=smtp requires/);
    }
  });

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
