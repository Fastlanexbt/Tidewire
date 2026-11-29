import type { Metadata } from 'next';
import { RegisterFlow } from '@/components/auth/register-flow';
import { redirectIfSignedIn } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Create your account' };

export default async function RegisterPage() {
  await redirectIfSignedIn(); // already signed in: straight to their home
  return <RegisterFlow />;
}
