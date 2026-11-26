/**
 * Password policy (SECURITY_AND_COMPLIANCE.md T8): at least 10 characters, not a well-known password, and not
 * built from the person's own email or name. Hashing is Better Auth's job; this only decides acceptability.
 *
 * The common-password list is a SHORT built-in list of the most reused passwords, not a breach database.
 * (A haveibeenpwned check would need an external call; it can be added later without changing callers.)
 */

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

/** Lower-case. Anything shorter than 10 characters is rejected by length first, so only 10+ are listed. */
const COMMON = new Set([
  'password12',
  'password123',
  'password1234',
  'password12345',
  'password!23',
  'password123!',
  'passw0rd123',
  'p@ssw0rd123',
  'p@ssword123',
  'qwertyuiop',
  'qwerty1234',
  'qwerty12345',
  'qwerty123456',
  'qwertyuiop1',
  '1234567890',
  '12345678901',
  '123456789012',
  '1234567890123',
  '0123456789',
  '0987654321',
  '1q2w3e4r5t',
  '1qaz2wsx3edc',
  'abcdefghij',
  'abcd123456',
  'abc1234567',
  'iloveyou12',
  'iloveyou123',
  'welcome123',
  'welcome1234',
  'letmein123',
  'letmein1234',
  'administrator',
  'admin12345',
  'admin123456',
  'changeme123',
  'changeme12',
  'trustno1234',
  'football123',
  'baseball123',
  'monkey12345',
  'dragon12345',
  'superman123',
  'sunshine123',
  'princess123',
  'whatever123',
  'internet123',
  'computer123',
  'starwars123',
  'bitcoin1234',
  'ethereum123',
  'cryptocurrency',
  'tidewire123',
  'tidewire1234',
  'qiewallet123',
  'qie123456',
  'aaaaaaaaaa',
  'a1b2c3d4e5',
  'zaq12wsxcde3',
  'passwordpassword',
  'qwertyqwerty',
  '1111111111',
  '0000000000',
  '9876543210',
]);

export type PasswordProblem = 'too_short' | 'too_long' | 'too_common' | 'contains_personal_info';

export interface PasswordContext {
  email?: string;
  name?: string;
}

/** Returns the first problem found, or null when the password is acceptable. */
export function passwordProblem(
  password: string,
  who: PasswordContext = {},
): PasswordProblem | null {
  if (password.length < MIN_PASSWORD_LENGTH) return 'too_short';
  if (password.length > MAX_PASSWORD_LENGTH) return 'too_long';
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return 'too_common';
  // A single repeated character, or an obvious run, is as bad as a listed password.
  if (/^(.)\1+$/.test(lower)) return 'too_common';
  const local = who.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) return 'contains_personal_info';
  const first = who.name?.trim().split(/\s+/)[0]?.toLowerCase();
  if (first && first.length >= 4 && lower.includes(first)) return 'contains_personal_info';
  return null;
}

export const PASSWORD_PROBLEM_MESSAGES: Record<PasswordProblem, string> = {
  too_short: `Use at least ${MIN_PASSWORD_LENGTH} characters`,
  too_long: `Use at most ${MAX_PASSWORD_LENGTH} characters`,
  too_common: 'That password is too common. Choose something less guessable',
  contains_personal_info: 'Do not include your name or email in your password',
};
