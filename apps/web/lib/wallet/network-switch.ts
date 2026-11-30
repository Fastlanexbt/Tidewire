import { appChainId, appChainParams } from './app-chain';
import { parseChainId, switchToChain } from './switch-chain';
import type { Eip1193Provider, SwitchResult } from './switch-chain';

/**
 * Moving the connected wallet to the app's chain (QIE Mainnet), ONE way for the whole app: the automatic switch right after a
 * connection (WalletNetworkGuard), the connect buttons, the "Switch to QIE Mainnet" buttons and the banner all call
 * `requestSwitchToApp`. Three rules, because wallets show a prompt for every request:
 *   - one request at a time: a second caller gets the first caller's answer (no two prompts, no "request already pending");
 *   - a wallet already on the app's chain is never asked (`eth_chainId` first);
 *   - `wallet_switchEthereumChain` first, and `wallet_addEthereumChain` (QIE Mainnet's own parameters, symbol QIE, the explorer)
 *     only when the wallet answers that it does not know the chain (error 4902); that logic is in switch-chain.ts.
 * The state (`switching`, `error`) is shared too, so every button shows the same busy and error words.
 */

export interface SwitchState {
  switching: boolean;
  error: string | null;
}

const IDLE: SwitchState = { switching: false, error: null };
let state: SwitchState = IDLE;
let inflight: Promise<SwitchResult> | null = null;
const listeners = new Set<() => void>();

function publish(next: SwitchState): void {
  state = next;
  for (const listener of listeners) listener();
}

export const subscribeSwitchState = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const getSwitchState = (): SwitchState => state;
export const getServerSwitchState = (): SwitchState => IDLE;

/** Forgets the last error (a new connection starts clean). */
export function clearSwitchError(): void {
  if (state.error !== null && !state.switching) publish(IDLE);
}

export function requestSwitchToApp(
  getProvider: () => Promise<Eip1193Provider>,
): Promise<SwitchResult> {
  if (inflight) return inflight;
  const run = (async (): Promise<SwitchResult> => {
    publish({ switching: true, error: null });
    try {
      const provider = await getProvider();
      const current = parseChainId(
        await provider.request({ method: 'eth_chainId' }).catch(() => null),
      );
      if (current === appChainId()) {
        publish(IDLE);
        return { ok: true, added: false };
      }
      const result = await switchToChain(provider, appChainParams());
      publish({ switching: false, error: result.ok ? null : result.message });
      return result;
    } catch {
      const message =
        'Your wallet did not switch networks. Switch it in the wallet, then try again.';
      publish({ switching: false, error: message });
      return { ok: false, reason: 'failed', message };
    }
  })().finally(() => {
    inflight = null;
  });
  inflight = run;
  return run;
}
