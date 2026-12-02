import type { SyncTrigger } from '@tidewire/core/sync';
import { after } from 'next/server';
import { webEnv } from '@/lib/env';
import { SYNC_BUDGETS, runSync } from '@/lib/sync';
import { bearerOf, secretsMatch } from '@/lib/sync/auth';

/**
 * GET or POST /api/internal/sync: starts `syncOnce` with the big budget and answers AT ONCE. Called by Vercel's own daily cron
 * (which sends `Authorization: Bearer <CRON_SECRET>` by itself), by the GitHub pinger and by any free external scheduler
 * (cron-job.org gives up after 30 s, so the request must not wait for the sync). The work runs after the response is sent
 * (Next's `after`, which Vercel keeps the function alive for, up to `maxDuration`); its outcome is written to the `SyncRun`
 * log and shown by /api/health, not returned here. It is the ONLY thing here that is not a page or a /api/v1 route, and the
 * secret is the only way in: no session, no cookie, no query parameter. Responses carry no secret and no RPC address.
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

const log = (message: string, fields: Record<string, unknown> = {}) =>
  console.log(
    JSON.stringify({ level: 'info', time: new Date().toISOString(), msg: message, ...fields }),
  );

async function handle(req: Request): Promise<Response> {
  const secret = webEnv().server.CRON_SECRET;
  if (!secret) return json({ error: 'not_configured' }, 503);
  const given = bearerOf(req.headers.get('authorization'));
  if (given === null || !secretsMatch(given, secret)) return json({ error: 'unauthorized' }, 401);

  const trigger = triggerOf(req);
  after(async () => {
    try {
      const result = await runSync(trigger, SYNC_BUDGETS.internal);
      if (result === null) return log('sync.internal_no_router');
      if (result.status === 'skipped')
        return log('sync.internal_skipped', { reason: result.reason });
      log('sync.internal_done', {
        trigger,
        status: result.status,
        durationMs: result.durationMs,
        blocksProcessed: result.blocksProcessed.toString(),
        eventsApplied: result.eventsApplied,
        behind: result.behind,
        error: result.error,
      });
    } catch (error) {
      log('sync.internal_failed', { message: error instanceof Error ? error.name : 'error' });
    }
  });
  return json({ ok: true, accepted: true, trigger }, 200);
}

export const GET = handle;
export const POST = handle;
