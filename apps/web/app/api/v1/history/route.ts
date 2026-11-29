import { historyQuery, listHistory } from '@tidewire/core';
import { handler, toHistoryPageView } from '@/lib/api';

/**
 * GET /api/v1/history?filter=all|sent|received|requests&limit=&cursor=: the active organization's sent, received and
 * requested items, newest first (the "Load more" of /app/history). The permissions are checked in the service.
 */
export const GET = handler({
  name: 'history.list',
  auth: 'org',
  query: historyQuery,
  async run({ ctx, query }) {
    return { body: toHistoryPageView(await listHistory(ctx, query)) };
  },
});
