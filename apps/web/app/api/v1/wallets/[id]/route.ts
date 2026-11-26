import { deleteWallet, patchWalletBody, updateWallet } from '@tidewire/core';
import { z } from 'zod';
import { handler, toWalletView } from '@/lib/api';

const idParam = z.object({ id: z.string().min(1).max(64) });

/** PATCH /api/v1/wallets/{id}: rename, or make this the receiving wallet. */
export const PATCH = handler({
  name: 'wallets.patch',
  auth: 'org',
  permission: 'wallets:manage',
  params: idParam,
  body: patchWalletBody,
  async run({ ctx, params, body }) {
    return { body: toWalletView(await updateWallet(ctx, params.id, body)) };
  },
});

/** DELETE /api/v1/wallets/{id}: refused (409) for the receiving wallet while open invoices or links need it. */
export const DELETE = handler({
  name: 'wallets.delete',
  auth: 'org',
  permission: 'wallets:manage',
  params: idParam,
  async run({ ctx, params }) {
    await deleteWallet(ctx, params.id);
    return { status: 204 };
  },
});
