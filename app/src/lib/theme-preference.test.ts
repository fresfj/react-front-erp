import { describe, expect, it, vi } from 'vitest';

import {
  applyNativeColorScheme,
  parseThemePreference,
  resolveColorScheme,
  THEME_STORAGE_KEY,
} from './theme-preference';

describe('parseThemePreference', () => {
  it('accepts only light or dark', () => {
    expect(THEME_STORAGE_KEY).toBe('@waiter:colorScheme');
    expect(parseThemePreference(null)).toBeNull();
    expect(parseThemePreference('system')).toBeNull();
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('dark')).toBe('dark');
  });
});

describe('applyNativeColorScheme', () => {
  it('skips Appearance.setColorScheme when the host does not implement it', () => {
    expect(() => applyNativeColorScheme('light', {})).not.toThrow();
  });

  it('calls Appearance.setColorScheme when the host implements it', () => {
    const setColorScheme = vi.fn();
    applyNativeColorScheme('dark', { setColorScheme });
    expect(setColorScheme).toHaveBeenCalledWith('dark');
  });
});

describe('resolveColorScheme', () => {
  it('prefers the persisted waiter choice over the system scheme', () => {
    expect(resolveColorScheme('light', 'dark')).toBe('light');
    expect(resolveColorScheme('dark', 'light')).toBe('dark');
  });

  it('falls back to the system scheme when no preference is stored', () => {
    expect(resolveColorScheme(null, 'dark')).toBe('dark');
    expect(resolveColorScheme(null, 'light')).toBe('light');
    expect(resolveColorScheme(null, null)).toBe('light');
  });
});

