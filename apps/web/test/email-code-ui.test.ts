import { describe, expect, it } from 'vitest';
import {
  codeErrorMessage,
  CODE_LENGTH,
  digitsOnly,
  isCompleteCode,
  looksLikeEmail,
  needsNewCode,
  normalizeEmail,
  RESEND_SECONDS,
} from '@/lib/auth/email-code';
import { CODES_PER_EMAIL_PER_HOUR, CODES_PER_IP_PER_HOUR } from '@/lib/auth/code-limits';

/** The code box and the messages of the email-code screen. */

describe('the code box', () => {
  it('accepts a paste in any common shape and keeps only the first six digits', () => {
    expect(digitsOnly('482913')).toBe('482913');
    expect(digitsOnly('482 913')).toBe('482913');
    expect(digitsOnly('482-913')).toBe('482913');
    expect(digitsOnly(' 482913\n')).toBe('482913');
    expect(digitsOnly('Code: 482913.')).toBe('482913');
    expect(digitsOnly('4829139999')).toBe('482913');
    expect(digitsOnly('abc')).toBe('');
    expect(CODE_LENGTH).toBe(6);
  });

  it('is complete only at exactly six digits (the sixth digit sends it)', () => {
    for (const n of ['', '1', '12345']) expect(isCompleteCode(n), n).toBe(false);
    expect(isCompleteCode('123456')).toBe(true);
    expect(isCompleteCode('1234567')).toBe(false);
    expect(isCompleteCode('12345a')).toBe(false);
    expect(isCompleteCode(digitsOnly('48 29 13'))).toBe(true);
  });

  it('"Resend code" is available after 30 seconds', () => {
    expect(RESEND_SECONDS).toBe(30);
  });
});

describe('the email field', () => {
  it('trims and lowercases, and only a plausible address enables Continue', () => {
    expect(normalizeEmail('  Ada@Example.COM ')).toBe('ada@example.com');
    for (const ok of ['a@b.co', ' ada@example.com ', 'first.last+tag@sub.example.org'])
      expect(looksLikeEmail(ok), ok).toBe(true);
    for (const bad of [
      '',
      'ada',
      'ada@',
      '@example.com',
      'ada@example',
      'a b@example.com',
      'ada@@example.com',
    ])
      expect(looksLikeEmail(bad), bad).toBe(false);
  });
});

describe('the messages', () => {
  it('a wrong code, an expired code and a locked code each say what to do', () => {
    expect(codeErrorMessage({ code: 'INVALID_OTP', status: 400 })).toBe(
      'That code is not right. Check it and try again.',
    );
    expect(codeErrorMessage({ code: 'OTP_EXPIRED', status: 400 })).toBe(
      'That code has expired. Send a new one.',
    );
    expect(codeErrorMessage({ code: 'TOO_MANY_ATTEMPTS', status: 400 })).toBe(
      'Too many wrong tries. Send a new code.',
    );
  });

  it('a rate limit and anything else have their own sentences, and none says whether an account exists', () => {
    expect(codeErrorMessage({ status: 429 })).toBe(
      'Too many attempts. Wait a minute and try again.',
    );
    expect(codeErrorMessage({ code: 'SOMETHING', status: 500 })).toBe(
      'Something went wrong. Try again, or send a new code.',
    );
    expect(codeErrorMessage(null)).toBe('Something went wrong. Try again, or send a new code.');
    for (const e of [
      { code: 'INVALID_OTP' },
      { code: 'OTP_EXPIRED' },
      { code: 'TOO_MANY_ATTEMPTS' },
      { status: 429 },
      {},
    ]) {
      expect(codeErrorMessage(e)).not.toMatch(/account|registered|exist|sign up|no user/i);
    }
  });

  it('only an expired or locked code needs a new one (a wrong code can just be retyped)', () => {
    expect(needsNewCode({ code: 'OTP_EXPIRED' })).toBe(true);
    expect(needsNewCode({ code: 'TOO_MANY_ATTEMPTS' })).toBe(true);
    expect(needsNewCode({ code: 'INVALID_OTP' })).toBe(false);
    expect(needsNewCode(null)).toBe(false);
  });
});

describe('the send limits', () => {
  it('are 5 per email and 20 per IP, per hour', () => {
    expect(CODES_PER_EMAIL_PER_HOUR).toBe(5);
    expect(CODES_PER_IP_PER_HOUR).toBe(20);
  });
});
