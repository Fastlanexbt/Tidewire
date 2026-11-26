import { POST as signup } from '@/app/api/v1/signup/route';
import { call, cookieFrom, GOOD_PASSWORD, uniqueEmail, uniqueHandle } from './harness';
import type { Harness } from './harness';

/** The first link in the most recent email sent to `to`. */
export function linkFor(h: Harness, to: string): string {
  const mail = [...h.mailbox.sent].reverse().find((m) => m.to === to);
  if (!mail) throw new Error(`no email was sent to ${to}`);
  const match = /https?:\/\/\S+/.exec(mail.text);
  if (!match) throw new Error('no link in the email');
  return match[0].replace(/[)\]>.,]+$/, '');
}

export interface Person {
  email: string;
  password: string;
  userId: string;
  orgId: string;
  /** Cookie header of a verified, signed-in session. */
  cookie: string;
}

/** Registers, "reads the email", verifies (auto sign-in) and returns a signed-in person. */
export async function registerAndSignIn(
  h: Harness,
  kind: 'INDIVIDUAL' | 'BUSINESS' = 'BUSINESS',
  over: Record<string, unknown> = {},
): Promise<Person> {
  const email = uniqueEmail(kind.toLowerCase());
  const body =
    kind === 'INDIVIDUAL'
      ? { accountType: 'INDIVIDUAL', country: 'NG', handle: uniqueHandle() }
      : { accountType: 'BUSINESS', country: 'KE', businessName: 'Acme Studio Ltd' };
  const r = await call(signup, '/api/v1/signup', {
    body: { name: 'Pat Person', email, password: GOOD_PASSWORD, ...body, ...over },
  });
  if (r.status !== 202) {
    const line = h.logs.find((l) => l.includes(String(r.json.requestId))) ?? '(no server log line)';
    throw new Error(`signup failed: ${r.status} ${JSON.stringify(r.json)} | ${line}`);
  }

  const verify = await h.auth.handler(
    new Request(linkFor(h, email), { headers: { 'x-forwarded-for': '10.9.9.9' } }),
  );
  const cookie = cookieFrom(verify);
  if (!cookie) throw new Error(`verification did not sign the user in (${verify.status})`);

  const user = await h.db.user.findUniqueOrThrow({ where: { email } });
  const member = await h.db.membership.findFirstOrThrow({ where: { userId: user.id } });
  return { email, password: GOOD_PASSWORD, userId: user.id, orgId: member.organizationId, cookie };
}
