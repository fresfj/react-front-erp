import { describe, expect, it } from 'vitest';

import { toSecureStoreKey } from './secure-store-key';

describe('toSecureStoreKey', () => {
  it('replaces Firebase colon separators', () => {
    expect(toSecureStoreKey('firebase:authUser:abc:[DEFAULT]')).toBe(
      'firebase_authUser_abc__DEFAULT_'
    );
  });

  it('keeps already-safe keys', () => {
    expect(toSecureStoreKey('waiter.session_1')).toBe('waiter.session_1');
  });
});
