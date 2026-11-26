/**
 * QIE ID and QIE Pass adapter (QIE_ECOSYSTEM.md §5).
 *
 * QIE has announced QIE ID (a payment name such as `john.qie`) and QIE Pass (reusable KYC), but as of
 * 24 Nov 2026 no public resolver contract or API was found. Until real API details are recorded in
 * PROGRESS_LOG, the only adapter is `unavailableQieId`: it resolves nothing, finds no names and reports
 * `'unknown'`, and the UI shows NO badge. **No fake verified badges, ever.**
 *
 * When the real API exists, implement `QieIdAdapter` against it and return that from `qieId()`; no caller changes.
 */

export type PassStatus = 'verified' | 'unverified' | 'unknown';

export interface QieIdAdapter {
  /** `john.qie` → address, or null when the name does not resolve (or resolution is unavailable). */
  resolveName(name: string): Promise<string | null>;
  /** address → the QIE ID name it carries, or null. */
  reverseLookup(address: string): Promise<string | null>;
  /** QIE Pass verification state of the wallet. `'unknown'` whenever real data is not available. */
  getPassStatus(address: string): Promise<PassStatus>;
}

/** The adapter used until QIE publishes a resolver API. Never throws, never invents a value. */
export const unavailableQieId: QieIdAdapter = {
  resolveName: async () => null,
  reverseLookup: async () => null,
  getPassStatus: async () => 'unknown',
};

/** The adapter the app uses. Swap the return value when real QIE data is available. */
export function qieId(): QieIdAdapter {
  return unavailableQieId;
}

/**
 * Which badge the UI may show. ONLY a real `'verified'` result earns one; `'unverified'` and `'unknown'`
 * show nothing (an absent badge never implies the person is unverified, and a made-up one would be a lie).
 */
export function passBadge(status: PassStatus): 'verified-with-qie-pass' | null {
  return status === 'verified' ? 'verified-with-qie-pass' : null;
}

export interface DisplayIdentity {
  /** What to show for a person or wallet: their QIE ID, else their @handle, else the short address. */
  label: string;
  source: 'qie-id' | 'handle' | 'address';
}

export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

/** QIE ID if the adapter knows one, else `@handle`, else the shortened address. */
export async function displayIdentity(
  adapter: QieIdAdapter,
  who: { address: string; handle?: string | null },
): Promise<DisplayIdentity> {
  const name = await adapter.reverseLookup(who.address);
  if (name) return { label: name, source: 'qie-id' };
  if (who.handle) return { label: `@${who.handle}`, source: 'handle' };
  return { label: shortAddress(who.address), source: 'address' };
}
