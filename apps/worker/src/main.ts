import { EnvValidationError, loadRootEnv, parseWorkerEnv } from '@tidewire/config';
import { startWorker } from './start';
import type { RunningWorker } from './start';

// The repo-root .env (if present) fills in anything not already set in the real environment.
const loaded = loadRootEnv();
if (!loaded.loaded) {
  console.warn('No .env file found at the repo root; using the process environment only.');
}

let worker: RunningWorker;
try {
  worker = await startWorker(parseWorkerEnv(process.env));
} catch (error) {
  if (error instanceof EnvValidationError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void worker.stop().finally(() => process.exit(0));
  });
}
