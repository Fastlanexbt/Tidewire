import type { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';
import { redirectIfSignedIn } from '@/lib/server/require-session';
import { safeNext } from '@/lib/security/route-gate';

export const metadata: Metadata = { title: 'Sign in with a password' };

/** /login/password: the password form, kept so accounts made with a password still work. */
export default async function PasswordLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const { next, reset } = await searchParams;
  await redirectIfSignedIn(next);
  return (
    <>
      {reset ? (
        <p
          role="status"
          className="mx-auto mt-6 max-w-md rounded-md border border-success-600/30 bg-success-50 px-3 py-2 text-center text-body text-success-600"
        >
          Your password was changed. Sign in with the new one.
        </p>
      ) : null}
      <LoginForm next={safeNext(next) ?? undefined} />
    </>
  );
}
