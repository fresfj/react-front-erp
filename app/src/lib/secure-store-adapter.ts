/**
 * AsyncStorage-compatible adapter over expo-secure-store for Firebase Auth.
 * getReactNativePersistence expects getItem / setItem / removeItem, which
 * SecureStore does not expose (it uses getItemAsync / setItemAsync).
 *
 * Keys are sanitized because SecureStore only allows [A-Za-z0-9._-].
 * Values larger than CHUNK_SIZE are split so iOS Keychain stays within
 * historical ~2048-byte limits.
 */

import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { toSecureStoreKey } from './secure-store-key';

export { toSecureStoreKey };

// ----------------------------------------------------------------------

const CHUNK_SIZE = 1800;
const COUNT_SUFFIX = '.__n';

function chunkKey(safeKey: string, index: number): string {
  return `${safeKey}.__c${index}`;
}

async function deleteChunks(safeKey: string, count: number): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (let i = 0; i < count; i += 1) {
    jobs.push(SecureStore.deleteItemAsync(chunkKey(safeKey, i)));
  }
  jobs.push(SecureStore.deleteItemAsync(`${safeKey}${COUNT_SUFFIX}`));
  await Promise.all(jobs);
}

async function nativeGetItem(key: string): Promise<string | null> {
  const safeKey = toSecureStoreKey(key);
  const countRaw = await SecureStore.getItemAsync(`${safeKey}${COUNT_SUFFIX}`);
  if (countRaw) {
    const count = Number(countRaw);
    if (!Number.isFinite(count) || count < 1) return null;
    const parts: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const part = await SecureStore.getItemAsync(chunkKey(safeKey, i));
      if (part == null) return null;
      parts.push(part);
    }
    return parts.join('');
  }
  return SecureStore.getItemAsync(safeKey);
}

async function nativeSetItem(key: string, value: string): Promise<void> {
  const safeKey = toSecureStoreKey(key);
  const previousCountRaw = await SecureStore.getItemAsync(`${safeKey}${COUNT_SUFFIX}`);
  const previousCount = previousCountRaw ? Number(previousCountRaw) : 0;

  if (value.length <= CHUNK_SIZE) {
    if (previousCount > 0) {
      await deleteChunks(safeKey, previousCount);
    }
    await SecureStore.setItemAsync(safeKey, value);
    return;
  }

  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += CHUNK_SIZE) {
    chunks.push(value.slice(offset, offset + CHUNK_SIZE));
  }

  await SecureStore.deleteItemAsync(safeKey);
  for (let i = 0; i < chunks.length; i += 1) {
    await SecureStore.setItemAsync(chunkKey(safeKey, i), chunks[i]);
  }
  await SecureStore.setItemAsync(`${safeKey}${COUNT_SUFFIX}`, String(chunks.length));

  if (previousCount > chunks.length) {
    for (let i = chunks.length; i < previousCount; i += 1) {
      await SecureStore.deleteItemAsync(chunkKey(safeKey, i));
    }
  }
}

async function nativeRemoveItem(key: string): Promise<void> {
  const safeKey = toSecureStoreKey(key);
  const countRaw = await SecureStore.getItemAsync(`${safeKey}${COUNT_SUFFIX}`);
  if (countRaw) {
    const count = Number(countRaw);
    if (Number.isFinite(count) && count > 0) {
      await deleteChunks(safeKey, count);
    }
  }
  await SecureStore.deleteItemAsync(safeKey);
}

/**
 * Persistence storage for getReactNativePersistence.
 * Native: SecureStore (Keychain / Keystore). Web: AsyncStorage fallback.
 * Migrates a leftover AsyncStorage auth key once, then deletes the plaintext copy.
 */
export const firebaseAuthStorage = {
  async getItem(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      return AsyncStorage.getItem(key);
    }
    const secureValue = await nativeGetItem(key);
    if (secureValue != null) return secureValue;

    const legacy = await AsyncStorage.getItem(key);
    if (legacy == null) return null;
    await nativeSetItem(key, legacy);
    await AsyncStorage.removeItem(key);
    return legacy;
  },

  async setItem(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      await AsyncStorage.setItem(key, value);
      return;
    }
    await nativeSetItem(key, value);
    await AsyncStorage.removeItem(key).catch(() => {});
  },

  async removeItem(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      await AsyncStorage.removeItem(key);
      return;
    }
    await nativeRemoveItem(key);
    await AsyncStorage.removeItem(key).catch(() => {});
  },
};
