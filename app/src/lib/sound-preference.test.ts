import { describe, expect, it } from 'vitest';

import { parseSoundEnabled, SOUND_STORAGE_KEY } from './sound-preference';

describe('parseSoundEnabled', () => {
  it('defaults to enabled', () => {
    expect(SOUND_STORAGE_KEY).toBe('@waiter:soundEnabled');
    expect(parseSoundEnabled(null)).toBe(true);
    expect(parseSoundEnabled('1')).toBe(true);
    expect(parseSoundEnabled('0')).toBe(false);
  });
});
