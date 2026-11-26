'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/primitives';
import { authClient } from '@/lib/auth/client';

export function SignOutButton({ variant = 'secondary' }: { variant?: 'secondary' | 'ghost' }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      busy={busy}
      full={false}
      onClick={async () => {
        setBusy(true);
        await authClient.signOut();
        router.push('/login');
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}
