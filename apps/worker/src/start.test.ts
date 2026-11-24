import { parseWorkerEnv } from '@tidewire/config';
import { fakeDevEnv } from '@tidewire/config/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startWorker } from './start';

afterEach(() => {
  vi.useRealTimers();
});

describe('worker', () => {
  it('starts, heartbeats and stops cleanly (smoke test)', () => {
    vi.useFakeTimers();
    const log = vi.fn();
    const worker = startWorker(parseWorkerEnv(fakeDevEnv()), log, 1000);

    expect(log).toHaveBeenCalledWith('worker.started', expect.objectContaining({ chainId: 31337 }));

    vi.advanceTimersByTime(2500);
    expect(log.mock.calls.filter(([msg]) => msg === 'worker.heartbeat')).toHaveLength(2);

    worker.stop();
    expect(log).toHaveBeenLastCalledWith('worker.stopped');
    vi.advanceTimersByTime(5000);
    expect(log.mock.calls.filter(([msg]) => msg === 'worker.heartbeat')).toHaveLength(2);
  });

  it('never logs secrets at startup', () => {
    const log = vi.fn();
    const env = parseWorkerEnv(fakeDevEnv({ GAS_DRIP_PRIVATE_KEY: `0x${'cd'.repeat(32)}` }));
    startWorker(env, log).stop();
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain('cdcdcdcd');
    expect(logged).not.toContain(env.BETTER_AUTH_SECRET);
    expect(logged).not.toContain(env.DATABASE_URL);
  });
});
