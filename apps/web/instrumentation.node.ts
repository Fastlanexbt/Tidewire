import { assertProductionDeployment } from '@tidewire/chain';
import { EnvValidationError } from '@tidewire/config';
import { webEnv } from './lib/env';

/**
 * Crashes the server at boot, with a clear message, when the environment is invalid. In production it also checks that
 * this build can only talk to QIE Mainnet with the real QUSDC and the router recorded for chain 1990 (a local chain id,
 * a missing deployment record or a mock token never reaches real users). Messages name variables, never values.
 */
export function assertWebEnvAtBoot(): void {
  try {
    const { server } = webEnv();
    if (server.NODE_ENV === 'production' && !server.LOCAL_PRODUCTION_CHECK) {
      assertProductionDeployment(server.CHAIN_ID);
    }
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(`\n${error.message}\n`);
      process.exit(1);
    }
    if (error instanceof Error && error.message.startsWith('This build is not fit to run')) {
      console.error(`\n${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}
