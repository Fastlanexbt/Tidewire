import { english, generateMnemonic, mnemonicToAccount } from 'viem/accounts';

/**
 * The recovery phrase of the wallet Tidewire can create IN THE BROWSER for someone who has none. Everything here runs on the
 * person's device: the phrase is generated here, shown once, checked here, encrypted here (crypto.ts) and never sent anywhere.
 * 12 English words (128 bits of entropy), the standard every wallet imports.
 */

export const PHRASE_WORDS = 12;
export const CONFIRM_WORDS = 3;

export function generateRecoveryPhrase(): string {
  return generateMnemonic(english, 128);
}

/** Lowercase, single spaces: what a person pastes or types is brought to one form. */
export function normalizePhrase(input: string): string {
  return input.trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');
}

/**
 * Is this a valid BIP-39 phrase: 12 or 24 words, every word on the English list, and the checksum right (the last bits are the
 * start of the SHA-256 of the rest)? Checked here, not trusted to the wallet libraries, which derive keys from ANY words
 * (a mistyped word would silently open a different, empty wallet).
 */
export async function isValidPhrase(input: string): Promise<boolean> {
  const words = normalizePhrase(input).split(' ');
  if (words.length !== 12 && words.length !== 24) return false;
  let bits = '';
  for (const word of words) {
    const index = english.indexOf(word);
    if (index < 0) return false;
    bits += index.toString(2).padStart(11, '0');
  }
  const entropyBits = (bits.length * 32) / 33;
  const entropy = new Uint8Array(new ArrayBuffer(entropyBits / 8));
  for (let i = 0; i < entropy.length; i++) entropy[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', entropy));
  const checksumBits = bits.length - entropyBits;
  const expected = (hash[0] as number).toString(2).padStart(8, '0').slice(0, checksumBits);
  return bits.slice(entropyBits) === expected;
}
/** The wallet's public address for a phrase (the first account, m/44'/60'/0'/0/0, as every wallet derives it). */
export function addressOfPhrase(phrase: string): `0x${string}` {
  return mnemonicToAccount(normalizePhrase(phrase)).address;
}

/**
 * Which words the person must type back to prove they wrote the phrase down: `CONFIRM_WORDS` different positions in order.
 * `random` is injectable for tests; the default is the browser's secure random source.
 */
export function pickConfirmationPositions(
  random: () => number = secureRandom,
  total = PHRASE_WORDS,
  count = CONFIRM_WORDS,
): number[] {
  const positions = new Set<number>();
  while (positions.size < count) positions.add(Math.floor(random() * total));
  return [...positions].sort((a, b) => a - b);
}

/** Do the typed words match the phrase at those positions (0-based)? Case and spaces around a word do not matter. */
export function confirmationMatches(
  phrase: string,
  positions: readonly number[],
  typed: readonly string[],
): boolean {
  const words = normalizePhrase(phrase).split(' ');
  return (
    positions.length === typed.length &&
    positions.every((position, i) => words[position] === (typed[i] ?? '').trim().toLowerCase())
  );
}

function secureRandom(): number {
  const buffer = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buffer);
  return (buffer[0] as number) / 2 ** 32;
}
