import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCard } from '@/components/auth/auth-card';
import { ResendVerification } from '@/components/auth/resend-verification';
import { Alert } from '@/components/ui/primitives';
import { getApiDeps, readSession } from '@/lib/api';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Verify your email' };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; error?: string }>;
}) {
  const params = await searchParams;
  const deps = getApiDeps();
  const session = await readSession(deps.auth, await headers());
  if (session?.user.emailVerified) redirect('/continue');
  // Signed in but unverified: we know the address. Otherwise use the one passed from the form.
  const email = session?.user.email ?? params.email ?? null;

  return (
    <AuthCard
      step={3}
      title="Check your email"
      subtitle={
        email ? `We sent a verification link to ${email}.` : 'We sent you a verification link.'
      }
      footer={
        <Link href="/login" className="font-medium text-brand-600 underline">
          Back to sign in
        </Link>
      }
    >
      {params.error ? (
        <Alert>That link is invalid or has expired. Ask for a new one below.</Alert>
      ) : null}
      <ol className="list-decimal space-y-1 pl-5 text-body text-text-muted">
        <li>Open the email from Tidewire.</li>
        <li>Click “Verify email”. You will be signed in and asked to connect your wallet.</li>
      </ol>
      {process.env.EMAIL_TRANSPORT === 'console' ? (
        <p className="text-caption text-text-muted">
          Development mode: the email is printed in the terminal that runs the app.
        </p>
      ) : null}
      {email ? <ResendVerification email={email} /> : null}
    </AuthCard>
  );
}
