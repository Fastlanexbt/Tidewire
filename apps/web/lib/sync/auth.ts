import { createHash, timingSafeEqual } from 'node:crypto';

/** Constant-time comparison of two strings of any length (both are hashed first, so the lengths never leak). */
export function secretsMatch(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/** The bearer token of an `Authorization` header, or null. */
export function bearerOf(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)$/.exec(header ?? '');
  return match ? (match[1] as string) : null;
}
