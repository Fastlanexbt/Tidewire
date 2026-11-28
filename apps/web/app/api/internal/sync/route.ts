import type { SyncTrigger } from '@tidewire/core/sync';
import { webEnv } from '@/lib/env';
import { SYNC_BUDGETS, runSync } from '@/lib/sync';
import { bearerOf, secretsMatch } from '@/lib/sync/auth';

/**
 * GET or POST /api/internal/sync: runs `syncOnce` with the big budget (50 s). Called by Vercel's own daily cron (which sends
 * `Authorization: Bearer <CRON_SECRET>` by itself), by the GitHub pinger (every 5 minutes) and by any free external
 * scheduler. It is the ONLY thing here that is not a page or a /api/v1 route, and the secret is the only way in: no
 * session, no cookie, no query parameter. Responses carry counts and a short error, never a secret or an RPC address.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

function triggerOf(req: Request): SyncTrigger {
  // Only a label for the run log; it grants nothing.
  const label = req.headers.get('x-sync-trigger');
  if (label === 'pinger' || label === 'admin') return label;
  return 'cron';
}

async function handle(req: Request): Promise<Response> {
  const secret = webEnv().server.CRON_SECRET;
  if (!secret) return json({ error: 'not_configured' }, 503);
  const given = bearerOf(req.headers.get('authorization'));
  if (given === null || !secretsMatch(given, secret)) return json({ error: 'unauthorized' }, 401);

  const result = await runSync(triggerOf(req), SYNC_BUDGETS.internal);
  if (result === null) return json({ ok: false, error: 'no_router_for_chain' }, 503);
  if (result.status === 'skipped') return json({ ok: true, skipped: result.reason }, 200);
  const body = {
    ok: result.status === 'ok',
    durationMs: result.durationMs,
    blocksProcessed: result.blocksProcessed.toString(),
    eventsApplied: result.eventsApplied,
    head: result.headBlock?.toString() ?? null,
    cursor: result.cursorBlock?.toString() ?? null,
    behind: result.behind,
    periodic: result.periodic,
    error: result.error,
  };
  return json(body, result.status === 'ok' ? 200 : 500);
}

export const GET = handle;
export const POST = handle;
