import { api } from '@/lib/api-client';

/**
 * The two signature flows, as plain browser functions. Each asks the SERVER for the text to sign (so the
 * client can never choose the domain, chain or statement), has the wallet sign it, and sends back only the
 * signature and the nonce.
 */

interface Challenge {
  message: string;
  nonce: string;
}

export interface SignArgs {
  address: string;
  sign: (message: string) => Promise<string>;
}

/** "Continue with QIE Wallet": signs a login challenge. The server sets the session cookie. */
export async function loginWithWallet({ address, sign }: SignArgs): Promise<void> {
  const challenge = await api.post<Challenge>('/api/v1/auth/wallet/challenge', { address });
  const signature = await sign(challenge.message);
  await api.post('/api/v1/auth/wallet/login', { address, signature, nonce: challenge.nonce });
}

export interface LinkedWallet {
  id: string;
  address: string;
  label: string;
  isReceiving: boolean;
  verified: boolean;
}

/** Proves ownership of a wallet and links it to the active organization (idempotent per attempt). */
export async function linkOwnWallet({
  address,
  sign,
  label,
}: SignArgs & { label: string }): Promise<LinkedWallet> {
  const challenge = await api.post<Challenge>('/api/v1/wallets/challenge', { address });
  const signature = await sign(challenge.message);
  return api.post<LinkedWallet>(
    '/api/v1/wallets',
    { address, signature, nonce: challenge.nonce, label },
    { idempotent: true },
  );
}
