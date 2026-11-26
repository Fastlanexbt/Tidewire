import { createLink, createLinkBody, listLinks, listLinksQuery } from '@tidewire/core';
import { handler, toLinkView } from '@/lib/api';

/** GET /api/v1/links?status=&cursor=: the organization's payment links, newest first. */
export const GET = handler({
  name: 'links.list',
  auth: 'org',
  permission: 'links:read',
  query: listLinksQuery,
  async run({ ctx, query, deps }) {
    const page = await listLinks(ctx, query);
    const now = deps.clock.now();
    return {
      body: {
        data: page.data.map((link) => toLinkView(link, deps.appUrl, now)),
        nextCursor: page.nextCursor,
      },
    };
  },
});

/** POST /api/v1/links [I]: single-use (default) or reusable, an optional future expiry. */
export const POST = handler({
  name: 'links.create',
  auth: 'org',
  permission: 'links:manage',
  idempotent: true,
  body: createLinkBody,
  async run({ ctx, body, deps }) {
    const link = await createLink(ctx, body);
    return { status: 201, body: toLinkView(link, deps.appUrl, deps.clock.now()) };
  },
});
