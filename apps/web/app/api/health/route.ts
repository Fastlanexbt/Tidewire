import pkg from '../../../package.json';

// No auth, no secrets: only the app version and the deployed commit.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({
    ok: true,
    version: pkg.version,
    // `||` (not `??`) so a blank value counts as unset.
    commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA || 'dev',
  });
}
