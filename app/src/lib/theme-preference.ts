export const THEME_STORAGE_KEY = '@waiter:colorScheme';

export type ThemePreference = 'light' | 'dark';

export type NativeColorScheme = ThemePreference | 'auto';

export type ColorSchemeAppearance = {
  setColorScheme?: (scheme: NativeColorScheme) => void;
};

export function parseThemePreference(raw: string | null): ThemePreference | null {
  if (raw === 'light' || raw === 'dark') return raw;
  return null;
}

export function applyNativeColorScheme(
  next: NativeColorScheme,
  appearance: ColorSchemeAppearance
): void {
  if (typeof appearance.setColorScheme === 'function') {
    appearance.setColorScheme(next);
  }
}

export function resolveColorScheme(
  preference: ThemePreference | null,
  system: string | null | undefined
): ThemePreference {
  if (preference === 'light' || preference === 'dark') return preference;
  return system === 'dark' ? 'dark' : 'light';
}
