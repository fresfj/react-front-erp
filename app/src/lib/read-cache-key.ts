/**
 * Pure key helper — no React Native imports, importable in Node/vitest.
 * Cache key format: waiter-cache:{enterpriseId}:{key}
 */
export function cacheStorageKey(enterpriseId: string, key: string): string {
  return `waiter-cache:${enterpriseId}:${key}`;
}

/** Prefix used to wipe every read-cache entry for one tenant on logout. */
export function cacheKeyPrefix(enterpriseId: string): string {
  return `waiter-cache:${enterpriseId}:`;
}
