export const SOUND_STORAGE_KEY = 'erp.sound.enabled';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readSoundEnabled(storage?: StorageLike): boolean {
  const store = resolveStorage(storage);
  if (!store) return true;
  const raw = store.getItem(SOUND_STORAGE_KEY);
  if (raw === null) return true;
  return raw !== 'false' && raw !== '0';
}

export function writeSoundEnabled(enabled: boolean, storage?: StorageLike): void {
  const store = resolveStorage(storage);
  if (!store) return;
  store.setItem(SOUND_STORAGE_KEY, enabled ? 'true' : 'false');
}
