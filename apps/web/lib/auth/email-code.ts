/** The pure parts of the email-code sign-in screen: what the code box accepts, how long before "Resend code", and the sentences. */

export const CODE_LENGTH = 6;
/** "Resend code" becomes available this many seconds after a code was sent. */
export const RESEND_SECONDS = 30;

/** Paste-friendly: everything that is not a digit is dropped ("482 913", "482-913" and " 482913\n" all work), at most six. */
export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '').slice(0, CODE_LENGTH);
}

export const isCompleteCode = (value: string): boolean =>
  value.length === CODE_LENGTH && /^\d+$/.test(value);

/** A tidy address for sending: trimmed and lowercase. */
export const normalizeEmail = (value: string): string => value.trim().toLowerCase();

/** A shape check only (the server decides). Keeps "Continue" off until the address could be one. */
export const looksLikeEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

/**
 * What the person reads when Better Auth refuses a code. The wrong-code, expired and locked cases each say what to do next; any
 * other failure is generic. `code` is Better Auth's error code; `status` is the HTTP status.
 */
export function codeErrorMessage(
  error: { code?: string | null; status?: number } | null | undefined,
): string {
  switch (error?.code) {
    case 'INVALID_OTP':
      return 'That code is not right. Check it and try again.';
    case 'OTP_EXPIRED':
      return 'That code has expired. Send a new one.';
    case 'TOO_MANY_ATTEMPTS':
      return 'Too many wrong tries. Send a new code.';
    default:
      return error?.status === 429
        ? 'Too many attempts. Wait a minute and try again.'
        : 'Something went wrong. Try again, or send a new code.';
  }
}

/** True when a new code is needed (the old one is dead), so the code box should clear and "Resend code" should be offered. */
export const needsNewCode = (error: { code?: string | null } | null | undefined): boolean =>
  error?.code === 'OTP_EXPIRED' || error?.code === 'TOO_MANY_ATTEMPTS';
