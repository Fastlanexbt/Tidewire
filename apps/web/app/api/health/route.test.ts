import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/health', () => {
  it('returns ok, the app version and a commit (smoke test)', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('GIT_COMMIT_SHA', 'abc1234');
    const res = GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: '0.0.0', commit: 'abc1234' });
  });

  it('exposes nothing but ok, version and commit', async () => {
    const body = (await GET().json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['commit', 'ok', 'version']);
  });
});
