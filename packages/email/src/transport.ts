/**
 * Email transports. Development uses `console` (the email, including its link, is printed to the terminal that
 * runs the app, so there is no mail server to run). Production uses `resend`. Tests use `memory`.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailTransport {
  readonly name: 'console' | 'resend' | 'memory';
  send(message: EmailMessage): Promise<void>;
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
}

/** Resend's REST API. The API key is only ever sent as a bearer token and never appears in an error message. */
export function resendTransport(options: ResendOptions): EmailTransport {
  const doFetch = options.fetch ?? fetch;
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
    },
  };
}

export interface TransportConfig {
  EMAIL_TRANSPORT: 'console' | 'resend';
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
}

/** Builds the transport the environment asks for. `resend` needs its key and sender (env validation checks too). */
export function createTransport(config: TransportConfig): EmailTransport {
  if (config.EMAIL_TRANSPORT === 'console') return consoleTransport();
  if (!config.RESEND_API_KEY || !config.EMAIL_FROM) {
    throw new Error('EMAIL_TRANSPORT=resend requires RESEND_API_KEY and EMAIL_FROM');
  }
  return resendTransport({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM });
}
