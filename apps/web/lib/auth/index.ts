import { authDb } from '@tidewire/core/system';
import { createTransport } from '@tidewire/email';
import { webEnv } from '../env';
import { createAuth } from './create-auth';
import type { Auth } from './create-auth';

export type { Auth } from './create-auth';

let cached: Auth | undefined;

/** The app's Better Auth instance, built once from the validated environment (server-only, lazy). */
export function getAuth(): Auth {
  if (!cached) {
    const { server } = webEnv();
    cached = createAuth({
      db: authDb(),
      secret: server.BETTER_AUTH_SECRET,
      baseURL: server.BETTER_AUTH_URL,
      transport: createTransport(server),
      production: server.NODE_ENV === 'production',
      // Never log the error object itself: a mail provider's error can echo request details.
      onError: (message, error) =>
        console.error(
          `[auth] ${message}: ${error instanceof Error ? error.name : 'unknown error'}`,
        ),
    });
  }
  return cached;
}
