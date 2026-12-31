import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';

import { useThemePreference } from '@/hooks/use-theme-preference';
import { resolveColorScheme } from '@/lib/theme-preference';

function subscribe(onStoreChange: () => void) {
  const subscription = Appearance.addChangeListener(onStoreChange);
  return () => subscription.remove();
}

export function useColorScheme() {
  // Match the server's fallback during hydration before reading the browser's color scheme.
  const system = useSyncExternalStore(subscribe, Appearance.getColorScheme, () => 'light' as const);
  const { preference } = useThemePreference();
  return resolveColorScheme(preference, system);
}
