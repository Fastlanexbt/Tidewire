import nodemailer from 'nodemailer';

/**
 * Email transports. Development uses `console` (the email, including its link, is printed to the terminal that
 * runs the app, so there is no mail server to run). Production uses `resend` (an API) or `smtp` (for example a Gmail
 * app password on smtp.gmail.com:465). Tests use `memory`.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailTransport {
  readonly name: 'console' | 'resend' | 'smtp' | 'memory';
  send(message: EmailMessage): Promise<void>;
  /** Checks the login without sending anything (SMTP only). */
  verify?(): Promise<void>;
}

const RULE = '─'.repeat(64);

/** Prints the plain-text email to the terminal. Contains the verification / reset link by design: dev only. */
export function consoleTransport(
  write: (line: string) => void = (l) => console.log(l),
): EmailTransport {
  return {
    name: 'console',
    async send(message) {
      write(
        [
          '',
          `${RULE}`,
          'EMAIL (console transport: this is not sent anywhere)',
          `To:      ${message.to}`,
          `Subject: ${message.subject}`,
          '',
          message.text.trim(),
          `${RULE}`,
          '',
        ].join('\n'),
      );
    },
  };
}

/** Collects messages in memory, for tests. */
export function memoryTransport(): EmailTransport & { sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return {
    name: 'memory',
    sent,
    async send(message) {
      sent.push(message);
    },
  };
}

export interface ResendOptions {
  apiKey: string;
  /** For example `Tidewire <no-reply@app.example.test>`. */
  from: string;
  fetch?: typeof fetch;
  /** Where the one-line "sent" record goes (the message id only: no address, subject, body or key). Defaults to the console. */
  log?: (line: string) => void;
}

/** Resend's REST API. The API key is only ever sent as a bearer token and never appears in an error message. */
export function resendTransport(options: ResendOptions): EmailTransport {
  const doFetch = options.fetch ?? fetch;
  const log = options.log ?? ((line: string) => console.log(line));
  return {
    name: 'resend',
    async send(message) {
      const response = await doFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: options.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });
      if (!response.ok) {
        throw new Error(`Resend rejected the email (HTTP ${response.status})`);
      }
      // Resend answers `{ "id": "..." }`. The id is not a secret and lets the sender find the message in Resend's dashboard.
      const body: unknown = await response.json().catch(() => null);
      const id =
        typeof body === 'object' && body !== null && 'id' in body && typeof body.id === 'string'
          ? body.id
          : null;
      log(
        JSON.stringify({
          level: 'info',
          time: new Date().toISOString(),
          msg: 'email.sent',
          transport: 'resend',
          id,
        }),
      );
    },
  };
}

/** The two calls the SMTP transport needs from a mail client (nodemailer provides them; tests pass a fake). */
export interface SmtpClient {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<unknown>;
  verify(): Promise<unknown>;
}

export interface SmtpOptions {
  host: string;
  port: number;
  user: string;
  password: string;
  /** For example `Tidewire <me@gmail.com>`. Gmail only accepts a From address that matches the login. */
  from: string;
  /** Tests inject a fake client; the default is nodemailer. */
  createClient?: (settings: Record<string, unknown>) => SmtpClient;
}

/** SMTP over nodemailer. Port 465 is implicit TLS ("secure"); any other port starts plain and upgrades with STARTTLS. */
export function smtpTransport(options: SmtpOptions): EmailTransport {
  // Google shows an app password in four groups of four letters with spaces; the spaces are not part of it.
  const password = /(^|\.)gmail\.com$/i.test(options.host)
    ? options.password.replace(/\s+/g, '')
    : options.password;
  const make =
    options.createClient ??
    ((settings) => nodemailer.createTransport(settings as never) as SmtpClient);
  const client = make({
    host: options.host,
    port: options.port,
    secure: options.port === 465,
    auth: { user: options.user, pass: password },
    // Serverless functions must not hang on a dead connection.
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 25_000,
  });
  // An error names the failing step (EAUTH, ECONNECTION ...) and the server's reply code, never the login or password.
  const describe = (error: unknown): string => {
    const e = error as { code?: unknown; responseCode?: unknown };
    const parts = [
      typeof e?.code === 'string' ? e.code : null,
      typeof e?.responseCode === 'number' ? `reply ${e.responseCode}` : null,
    ];
    return parts.filter(Boolean).join(', ') || 'unknown error';
  };
  return {
    name: 'smtp',
    async send(message) {
      try {
        await client.sendMail({
          from: options.from,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
        });
      } catch (error) {
        throw new Error(`The SMTP server did not accept the email (${describe(error)})`);
      }
    },
    async verify() {
      try {
        await client.verify();
      } catch (error) {
        throw new Error(`SMTP login check failed (${describe(error)})`);
      }
    },
  };
}

export interface TransportConfig {
  EMAIL_TRANSPORT: 'console' | 'resend' | 'smtp';
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
}

/**
 * Builds the transport the environment asks for. `resend` needs its key and sender; `smtp` needs host, port, user,
 * password and sender (env validation checks too).
 */
export function createTransport(config: TransportConfig): EmailTransport {
  if (config.EMAIL_TRANSPORT === 'console') return consoleTransport();
  if (config.EMAIL_TRANSPORT === 'smtp') {
    if (
      !config.SMTP_HOST ||
      !config.SMTP_PORT ||
      !config.SMTP_USER ||
      !config.SMTP_PASSWORD ||
      !config.EMAIL_FROM
    ) {
      throw new Error(
        'EMAIL_TRANSPORT=smtp requires SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM',
      );
    }
    return smtpTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      user: config.SMTP_USER,
      password: config.SMTP_PASSWORD,
      from: config.EMAIL_FROM,
    });
  }
  if (!config.RESEND_API_KEY || !config.EMAIL_FROM) {
    throw new Error('EMAIL_TRANSPORT=resend requires RESEND_API_KEY and EMAIL_FROM');
  }
  return resendTransport({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM });
}
