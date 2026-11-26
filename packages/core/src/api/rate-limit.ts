import type { Clock } from '../context';

/**
 * Rate limiting (API_SPECIFICATION §1: auth 10/min per IP, authenticated API 300/min per user). The port is
 * tiny so production can back it with Upstash Redis (shared across instances) while development and tests use
 * the in-memory limiter below.
 */

export interface RateRule {
  /** Requests allowed per window. */
  limit: number;
  windowSeconds: number;
}

export interface RateResult {
  allowed: boolean;
  remaining: number;
  /** Seconds until the window resets (the Retry-After value when not allowed). */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, rule: RateRule): Promise<RateResult>;
}

/** Fixed-window counter in process memory. Fine for one instance; not shared between instances. */
export class MemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<string, { count: number; resetsAt: number }>();

  constructor(private readonly clock: Clock) {}

  async check(key: string, rule: RateRule): Promise<RateResult> {
    const now = this.clock.now().getTime();
    this.sweep(now);
    const found = this.windows.get(key);
    const win =
      found && found.resetsAt > now
        ? found
        : { count: 0, resetsAt: now + rule.windowSeconds * 1000 };
    win.count += 1;
    this.windows.set(key, win);
    const retryAfterSeconds = Math.max(1, Math.ceil((win.resetsAt - now) / 1000));
    return {
      allowed: win.count <= rule.limit,
      remaining: Math.max(0, rule.limit - win.count),
      retryAfterSeconds,
    };
  }

  /** Keeps the map from growing without bound. */
  private sweep(now: number): void {
    if (this.windows.size < 5000) return;
    for (const [key, win] of this.windows) if (win.resetsAt <= now) this.windows.delete(key);
  }
}

/** A limiter that never limits: only for tests of unrelated behaviour. */
export const unlimited: RateLimiter = {
  check: async (_key, rule) => ({ allowed: true, remaining: rule.limit, retryAfterSeconds: 0 }),
};
