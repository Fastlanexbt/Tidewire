import { redirect } from 'next/navigation';
import { postAuthPath, START_PATH } from '@/lib/home-path';
import { requireUser } from '@/lib/server/require-session';

/**
 * Where every sign-in lands (the email code, the password form, "Continue with QIE Wallet", a verification link, the end of
 * setup). One decision, made on the server before anything renders (see postAuthPath in lib/home-path.ts):
 * - no account set up yet (a first-time email code): the short setup step, /start;
 * - otherwise a safe internal `?next=` path that their account type may see;
 * - otherwise their home: Individual → /home, Business and Global → /app (ACCOUNT_TYPES.md §2).
 * The wallet step is optional and never blocks the way home: Home shows a "Connect a wallet" prompt.
 */
export const dynamic = 'force-dynamic';

export default async function ContinuePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const { active } = await requireUser();
  if (!active) redirect(START_PATH);
  redirect(postAuthPath({ accountType: active.org.accountType, next }));
}
