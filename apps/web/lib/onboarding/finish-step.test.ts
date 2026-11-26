import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FINISH_REQUEST_TIMEOUT_MESSAGE,
  FINISH_REQUEST_TIMEOUT_MS,
  finishOnboardingStep,
} from './finish-step';

const describeError = (e: unknown) => (e instanceof Error ? `words: ${e.message}` : 'words');

describe('finishOnboardingStep: Continue always ends in a redirect or a message', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('on success it navigates exactly once', async () => {
    const navigate = vi.fn();
    const result = await finishOnboardingStep({
      post: async () => ({ done: true }),
      navigate,
      describeError,
    });
    expect(result).toEqual({ ok: true });
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('a failed request gives words and does not navigate', async () => {
    const navigate = vi.fn();
    const result = await finishOnboardingStep({
      post: async () => {
        throw new Error('Too many requests');
      },
      navigate,
      describeError,
    });
    expect(result).toEqual({ ok: false, reason: 'failed', message: 'words: Too many requests' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('a request that never answers ends in a message after the deadline, not an endless wait', async () => {
    const navigate = vi.fn();
    const pending = finishOnboardingStep({
      post: () => new Promise(() => {}),
      navigate,
      describeError,
    });
    await vi.advanceTimersByTimeAsync(FINISH_REQUEST_TIMEOUT_MS - 1);
    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(await pending).toEqual({
      ok: false,
      reason: 'timeout',
      message: FINISH_REQUEST_TIMEOUT_MESSAGE,
    });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('a navigation that throws is reported, and the deadline timer is cleaned up', async () => {
    const result = await finishOnboardingStep({
      post: async () => null,
      navigate: () => {
        throw new Error('blocked');
      },
      describeError,
    });
    expect(result).toEqual({ ok: false, reason: 'failed', message: 'words: blocked' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('honours a custom deadline', async () => {
    const pending = finishOnboardingStep({
      post: () => new Promise(() => {}),
      navigate: vi.fn(),
      describeError,
      timeoutMs: 1000,
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect((await pending).ok).toBe(false);
  });
});
