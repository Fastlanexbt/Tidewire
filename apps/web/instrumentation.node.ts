import { EnvValidationError } from '@tidewire/config';
import { webEnv } from './lib/env';

/** Crashes the server at boot, with a clear message, when the environment is invalid. */
export function assertWebEnvAtBoot(): void {
  try {
    webEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(`\n${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}
