/**
 * The wallet provider is plain code; the passcode and approval prompts are screens. This is the small meeting point: the provider
 * calls `requestUnlock()` / `requestConfirm()` and gets a promise; the host component (components/wallet/local) shows the prompt
 * and settles it. One prompt at a time; a second request waits for the first.
 */

export interface TxDetails {
  to: string | null;
  valueWei: bigint;
  chainName: string;
  hasData: boolean;
}

export type Prompt =
  | { kind: 'unlock'; resolve: () => void; reject: (error: Error) => void }
  | { kind: 'confirm'; details: TxDetails; resolve: (approved: boolean) => void };

let current: Prompt | null = null;
const queue: (() => void)[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const currentPrompt = (): Prompt | null => current;
export function subscribePrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function show(make: (done: () => void) => Prompt): void {
  const start = () => {
    current = make(() => {
      current = null;
      notify();
      queue.shift()?.();
    });
    notify();
  };
  if (current === null) start();
  else queue.push(start);
}

/** Resolves once the wallet is unlocked; rejects if the person cancels. */
export function requestUnlock(): Promise<void> {
  return new Promise((resolve, reject) => {
    show((done) => ({
      kind: 'unlock',
      resolve: () => {
        done();
        resolve();
      },
      reject: (error) => {
        done();
        reject(error);
      },
    }));
  });
}

/** Resolves true when the person approves the transaction, false when they reject it. */
export function requestConfirm(details: TxDetails): Promise<boolean> {
  return new Promise((resolve) => {
    show((done) => ({
      kind: 'confirm',
      details,
      resolve: (approved) => {
        done();
        resolve(approved);
      },
    }));
  });
}
