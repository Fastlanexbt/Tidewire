import {
  archiveRecipient,
  getRecipient,
  patchRecipientBody,
  updateRecipient,
} from '@tidewire/core';
import { handler, toRecipientView } from '@/lib/api';
import { idParams } from '@/lib/api/params';

export const GET = handler({
  name: 'recipients.get',
  auth: 'org',
  permission: 'recipients:read',
  params: idParams,
  async run({ ctx, params }) {
    return { body: toRecipientView(await getRecipient(ctx, params.id)) };
  },
});

/** PATCH /api/v1/recipients/{id}: edit, or `{ "restore": true }` to bring an archived recipient back. */
export const PATCH = handler({
  name: 'recipients.update',
  auth: 'org',
  permission: 'recipients:manage',
  params: idParams,
  body: patchRecipientBody,
  async run({ ctx, params, body }) {
    return { body: toRecipientView(await updateRecipient(ctx, params.id, body)) };
  },
});

/** DELETE /api/v1/recipients/{id}: soft archive. The recipient and its payments are kept. */
export const DELETE = handler({
  name: 'recipients.archive',
  auth: 'org',
  permission: 'recipients:manage',
  params: idParams,
  async run({ ctx, params }) {
    return { body: toRecipientView(await archiveRecipient(ctx, params.id)) };
  },
});
