import { describe, expect, it } from 'vitest';
import { HANDLE_PATTERN, RESERVED_HANDLES, suggestHandle } from './handles';

describe('suggestHandle', () => {
  it('uses the part of the email before the @, lowercased', () => {
    expect(suggestHandle('Chidi.Okafor@example.com')).toBe('chidi_okafor');
    expect(suggestHandle('ada@example.com')).toBe('ada');
  });

  it('turns anything outside a-z, 0-9 and underscore into one underscore and trims the ends', () => {
    expect(suggestHandle('a+tag..b-c@x.test')).toBe('a_tag_b_c');
    expect(suggestHandle('__x.y__@x.test')).toBe('x_y');
    expect(suggestHandle('émile@x.test')).toBe('emile');
  });

  it('is 3 to 20 characters: short ones are padded, long ones cut', () => {
    expect(suggestHandle('al@x.test')).toBe('aluser');
    expect(suggestHandle('@x.test')).toBe('user');
    expect(suggestHandle('a-very-long-name-indeed-yes@x.test')).toHaveLength(20);
  });

  it('adds the salt (digits only) and still fits 20 characters', () => {
    expect(suggestHandle('ada@x.test', '42')).toBe('ada42');
    expect(suggestHandle('ada@x.test', '4x2!')).toBe('ada42');
    const long = suggestHandle('a-very-long-name-indeed-yes@x.test', '12345');
    expect(long).toHaveLength(20);
    expect(long.endsWith('12345')).toBe(true);
  });

  it('is never reserved, and always a valid handle', () => {
    for (const email of [
      'admin@x.test',
      'support@x.test',
      'tidewire@x.test',
      'qie@x.test',
      'root@x.test',
    ]) {
      const handle = suggestHandle(email);
      expect(RESERVED_HANDLES.has(handle), email).toBe(false);
      expect(HANDLE_PATTERN.test(handle), email).toBe(true);
    }
    for (const weird of ['!!!@x.test', '123@x.test', '_@x.test', 'ñ@x.test']) {
      expect(HANDLE_PATTERN.test(suggestHandle(weird)), weird).toBe(true);
    }
  });
});
