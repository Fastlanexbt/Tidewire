import type { Metadata } from 'next';
import { EmailCodeFlow } from '@/components/auth/email-code-flow';
import { redirectIfSignedIn } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Create your account' };

/** /register: the same email-code screen as /login. A new address is asked "How will you use Tidewire?" once, at /start. */
export default async function RegisterPage() {
  await redirectIfSignedIn(); // already signed in: straight to their home
  return <EmailCodeFlow mode="register" />;
}
