import { it, expect, describe } from 'vitest';

import { readSoundEnabled, SOUND_STORAGE_KEY, writeSoundEnabled } from './sound-storage';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe('sound storage', () => {
  it('defaults to enabled', () => {
    expect(readSoundEnabled(createMemoryStorage())).toBe(true);
  });

  it('persists disabled state', () => {
    const storage = createMemoryStorage();
    writeSoundEnabled(false, storage);
    expect(storage.getItem(SOUND_STORAGE_KEY)).toBe('false');
    expect(readSoundEnabled(storage)).toBe(false);
  });
});
