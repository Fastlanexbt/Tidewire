import type { Metadata } from 'next';
import { EmailCodeFlow } from '@/components/auth/email-code-flow';
import { redirectIfSignedIn } from '@/lib/server/require-session';
import { safeNext } from '@/lib/security/route-gate';

export const metadata: Metadata = { title: 'Sign in' };

/** /login: the email-code screen (the same one as /register). Password sign-in is /login/password. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  await redirectIfSignedIn(next); // already signed in: straight to their home
  return <EmailCodeFlow mode="login" next={safeNext(next) ?? undefined} />;
}
