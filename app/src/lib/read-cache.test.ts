import { describe, expect, it } from 'vitest';

import { cacheKeyPrefix, cacheStorageKey } from './read-cache-key';

describe('cacheStorageKey', () => {
  it('scopes cache by enterprise and key', () => {
    expect(cacheStorageKey('ent1', 'products')).toBe('waiter-cache:ent1:products');
  });

  it('scopes cache for sessions key', () => {
    expect(cacheStorageKey('ent1', 'sessions')).toBe('waiter-cache:ent1:sessions');
  });

  it('scopes cache for tables key', () => {
    expect(cacheStorageKey('ent1', 'tables')).toBe('waiter-cache:ent1:tables');
  });

  it('uses different enterprise id', () => {
    expect(cacheStorageKey('ent2', 'products')).toBe('waiter-cache:ent2:products');
  });

  it('builds a tenant prefix for logout wipe', () => {
    expect(cacheKeyPrefix('ent1')).toBe('waiter-cache:ent1:');
    expect(cacheStorageKey('ent1', 'tables').startsWith(cacheKeyPrefix('ent1'))).toBe(true);
    expect(cacheStorageKey('ent2', 'tables').startsWith(cacheKeyPrefix('ent1'))).toBe(false);
  });
});
