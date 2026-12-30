import { it, expect, describe } from 'vitest';

import { shouldPlaySound } from './play-sound';

describe('shouldPlaySound', () => {
  it('blocks every sound when the global toggle is off', () => {
    expect(shouldPlaySound(false)).toBe(false);
  });

  it('allows sound when the global toggle is on', () => {
    expect(shouldPlaySound(true)).toBe(true);
  });
});
