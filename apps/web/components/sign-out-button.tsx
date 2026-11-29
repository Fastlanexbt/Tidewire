'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/primitives';
import { authClient } from '@/lib/auth/client';

export function SignOutButton({
  variant = 'secondary',
  fullWidth = false,
}: {
  variant?: 'secondary' | 'ghost';
  /** Fills the width of a menu (the account menu). */
  fullWidth?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      busy={busy}
      full={fullWidth}
      // In a menu the row stays 44px tall on a desktop too (the compact 40px desktop button is for forms).
      className={fullWidth ? 'lg:!h-11' : ''}
      onClick={async () => {
        setBusy(true);
        await authClient.signOut();
        router.replace('/login');
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}
