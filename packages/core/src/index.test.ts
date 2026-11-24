import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index';

describe('@tidewire/core', () => {
  it('loads (smoke test)', () => {
    expect(PACKAGE_NAME).toBe('@tidewire/core');
  });
});
