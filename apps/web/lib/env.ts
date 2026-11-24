import { parseWebEnv } from '@tidewire/config';

type WebEnv = ReturnType<typeof parseWebEnv>;

let cached: WebEnv | undefined;

/**
 * Validated server and client environment for the web app. Parsed once; throws an
 * EnvValidationError (variable names only, never values) if anything is missing or invalid.
 * Server-only: do not import this from client components.
 */
export function webEnv(): WebEnv {
  cached ??= parseWebEnv({
    ...process.env,
    // Referenced statically so Next can inline them into the browser bundle too.
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_CHAIN_ID: process.env.NEXT_PUBLIC_CHAIN_ID,
  });
  return cached;
}
