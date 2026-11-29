/**
 * Encrypts the recovery phrase with the person's passcode, in the browser, with Web Crypto: PBKDF2-SHA-256 (600,000 rounds, a
 * random 16-byte salt) turns the passcode into an AES-256-GCM key, and a random 12-byte IV makes every encryption different. Only
 * this encrypted blob is ever stored. The passcode and the phrase never leave the device; there is no network call in this file.
 *
 * A wrong passcode is detected by AES-GCM's authentication tag: decrypting simply fails (`WrongPasscodeError`), nothing is
 * returned, and nothing reveals which part was wrong.
 */

export const MIN_PASSCODE_LENGTH = 8;
export const PBKDF2_ROUNDS = 600_000;

export interface EncryptedBlob {
  v: 1;
  kdf: 'PBKDF2-SHA256';
  rounds: number;
  /** base64 */
  salt: string;
  iv: string;
  ct: string;
}

export class WrongPasscodeError extends Error {
  constructor() {
    super('That passcode is not right.');
    this.name = 'WrongPasscodeError';
  }
}

export class WeakPasscodeError extends Error {
  constructor() {
    super(`Use at least ${MIN_PASSCODE_LENGTH} characters.`);
    this.name = 'WeakPasscodeError';
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(text);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

async function keyFromPasscode(
  passcode: string,
  salt: Uint8Array<ArrayBuffer>,
  rounds: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passcode), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** `rounds` is a parameter only so a test can run fast; the app always uses PBKDF2_ROUNDS. */
export async function encryptPhrase(
  phrase: string,
  passcode: string,
  rounds: number = PBKDF2_ROUNDS,
): Promise<EncryptedBlob> {
  if (passcode.length < MIN_PASSCODE_LENGTH) throw new WeakPasscodeError();
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const key = await keyFromPasscode(passcode, salt, rounds);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(phrase)),
  );
  return {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    rounds,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ct: toBase64(ct),
  };
}

export async function decryptPhrase(blob: EncryptedBlob, passcode: string): Promise<string> {
  if (blob.v !== 1 || blob.kdf !== 'PBKDF2-SHA256' || !Number.isInteger(blob.rounds)) {
    throw new Error('This wallet was saved by a newer version and cannot be opened here.');
  }
  try {
    const key = await keyFromPasscode(passcode, fromBase64(blob.salt), blob.rounds);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(blob.iv) },
      key,
      fromBase64(blob.ct),
    );
    return decoder.decode(plain);
  } catch {
    throw new WrongPasscodeError();
  }
}

/** Is this value shaped like a blob this code wrote (read back from storage, so it is checked, not trusted)? */
export function isEncryptedBlob(value: unknown): value is EncryptedBlob {
  if (typeof value !== 'object' || value === null) return false;
  const b = value as Record<string, unknown>;
  return (
    b.v === 1 &&
    b.kdf === 'PBKDF2-SHA256' &&
    typeof b.rounds === 'number' &&
    typeof b.salt === 'string' &&
    typeof b.iv === 'string' &&
    typeof b.ct === 'string'
  );
}
