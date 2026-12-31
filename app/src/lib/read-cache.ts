import AsyncStorage from '@react-native-async-storage/async-storage';

import { cacheKeyPrefix, cacheStorageKey } from './read-cache-key';

export { cacheKeyPrefix, cacheStorageKey };

// ----------------------------------------------------------------------

/**
 * Persist any serialisable value to AsyncStorage under the scoped key.
 * Errors are silently swallowed so a failing write never breaks a snapshot.
 */
export async function saveReadCache(
  enterpriseId: string,
  key: string,
  value: unknown
): Promise<void> {
  try {
    await AsyncStorage.setItem(cacheStorageKey(enterpriseId, key), JSON.stringify(value));
  } catch {
    // Ignore storage errors; live data remains primary source of truth.
  }
}

/**
 * Load a previously cached value. Returns null on miss or parse error.
 */
export async function loadReadCache<T>(
  enterpriseId: string,
  key: string
): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(cacheStorageKey(enterpriseId, key));
    if (raw == null) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Remove every waiter-cache:{enterpriseId}:* key for the signed-in store.
 */
export async function clearTenantReadCache(enterpriseId: string): Promise<void> {
  if (!enterpriseId) return;
  try {
    const prefix = cacheKeyPrefix(enterpriseId);
    const keys = await AsyncStorage.getAllKeys();
    const tenantKeys = keys.filter((key) => key.startsWith(prefix));
    if (tenantKeys.length > 0) {
      await AsyncStorage.multiRemove(tenantKeys);
    }
  } catch {
    // Ignore storage errors; logout still proceeds.
  }
}
