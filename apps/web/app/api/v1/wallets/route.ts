import { linkWallet, linkWalletBody, listWallets } from '@tidewire/core';
import { challengeSite, handler, toWalletView } from '@/lib/api';
import { readBalances } from '@/lib/chain/balances';

/** GET /api/v1/wallets: the organization's wallets with live balances (null when the chain cannot be read). */
export const GET = handler({
  name: 'wallets.list',
  auth: 'org',
  permission: 'org:read',
  async run({ ctx }) {
    const wallets = await listWallets(ctx);
    const data = await Promise.all(
      wallets.map(async (w) => toWalletView(w, await readBalances(w.chainId, w.address))),
    );
    return { body: { data } };
  },
});

/** POST /api/v1/wallets [I]: link a wallet after it signed the challenge. The nonce is single-use. */
export const POST = handler({
  name: 'wallets.link',
  auth: 'org',
  permission: 'wallets:manage',
  idempotent: true,
  body: linkWalletBody,
  async run({ ctx, body, deps }) {
    const wallet = await linkWallet(ctx, challengeSite(deps), body);
    return { status: 201, body: toWalletView(wallet) };
  },
});
