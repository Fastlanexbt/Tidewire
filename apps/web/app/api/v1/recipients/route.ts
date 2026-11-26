import {
  createRecipient,
  createRecipientBody,
  listRecipients,
  listRecipientsQuery,
} from '@tidewire/core';
import { handler, toRecipientView } from '@/lib/api';

/** GET /api/v1/recipients?q=&status=&limit=&cursor=: the organization's recipients, by name. */
export const GET = handler({
  name: 'recipients.list',
  auth: 'org',
  permission: 'recipients:read',
  query: listRecipientsQuery,
  async run({ ctx, query }) {
    const page = await listRecipients(ctx, query);
    return { body: { data: page.data.map(toRecipientView), nextCursor: page.nextCursor } };
  },
});

/** POST /api/v1/recipients [I]: add a recipient. The wallet address is checksummed; a duplicate is 409. */
export const POST = handler({
  name: 'recipients.create',
  auth: 'org',
  permission: 'recipients:manage',
  idempotent: true,
  body: createRecipientBody,
  async run({ ctx, body, deps }) {
    const recipient = await createRecipient(ctx, deps.chainId, body);
    return { status: 201, body: toRecipientView(recipient) };
  },
});
