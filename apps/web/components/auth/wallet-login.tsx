'use client';

import { useRouter } from 'next/navigation';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { continueUrl } from '@/lib/home-path';
import { loginWithWallet } from '@/lib/wallet/flows';

/**
 * "Continue with QIE Wallet", the first wallet option on /login and /register. A wallet that is linked to a
 * verified account signs in; any other wallet is told to create an account first (a new visitor registers, which
 * includes email verification, and links the wallet during onboarding).
 */
export function WalletLogin({ next }: { next?: string }) {
  const router = useRouter();
  return (
    <WalletConnectButton
      action={{
        label: (name) => `Continue with ${name}`,
        async run(args) {
          await loginWithWallet(args);
          router.replace(continueUrl(next));
          router.refresh();
        },
      }}
    />
  );
}
