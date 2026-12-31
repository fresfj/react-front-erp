import { useColorScheme as useNativeColorScheme } from 'react-native';

import { useThemePreference } from '@/hooks/use-theme-preference';
import { resolveColorScheme } from '@/lib/theme-preference';

export function useColorScheme() {
  const system = useNativeColorScheme();
  const { preference } = useThemePreference();
  return resolveColorScheme(preference, system);
}
