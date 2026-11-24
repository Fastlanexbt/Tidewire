import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index';

describe('@tidewire/chain', () => {
  it('loads (smoke test)', () => {
    expect(PACKAGE_NAME).toBe('@tidewire/chain');
  });
});
