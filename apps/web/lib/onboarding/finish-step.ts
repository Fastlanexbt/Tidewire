/**
 * "Continue" on /onboarding must always END: in a redirect or in words, never in a spinner that runs forever.
 *
 *  - the request is given a deadline (a hung or very slow server becomes a message, not an endless wait);
 *  - on success the page leaves with a FULL page navigation. That cannot get stuck in client router state: a soft
 *    `router.push` followed by `router.refresh()` can lose the navigation, or fall back to a browser navigation with a
 *    console error, while the button still spins;
 *  - after navigating there is a second deadline: if the next page still has not replaced this one, the button
 *    comes back with a message.
 */

export const FINISH_REQUEST_TIMEOUT_MS = 45_000;
export const FINISH_NAVIGATION_TIMEOUT_MS = 40_000;
export const FINISH_REQUEST_TIMEOUT_MESSAGE =
  'This is taking longer than expected. Your wallet is saved. Press Continue to try again.';
export const FINISH_NAVIGATION_TIMEOUT_MESSAGE =
  'The next page is taking too long to open. Press Continue to try again.';

export type FinishResult =
  { ok: true } | { ok: false; message: string; reason: 'failed' | 'timeout' };

export interface FinishDeps {
  /** Records that the step is finished (POST /api/v1/me/onboarding). */
  post(): Promise<unknown>;
  /** Leaves the page (a full navigation to /continue). */
  navigate(): void;
  /** The words for a failed request. */
  describeError(error: unknown): string;
  timeoutMs?: number;
}

export async function finishOnboardingStep(deps: FinishDeps): Promise<FinishResult> {
  const timeoutMs = deps.timeoutMs ?? FINISH_REQUEST_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  try {
    const outcome = await Promise.race([deps.post().then(() => 'done' as const), deadline]);
    if (outcome === 'timeout') {
      return { ok: false, reason: 'timeout', message: FINISH_REQUEST_TIMEOUT_MESSAGE };
    }
  } catch (error) {
    return { ok: false, reason: 'failed', message: deps.describeError(error) };
  } finally {
    clearTimeout(timer);
  }
  try {
    deps.navigate();
  } catch (error) {
    return { ok: false, reason: 'failed', message: deps.describeError(error) };
  }
  return { ok: true };
}
