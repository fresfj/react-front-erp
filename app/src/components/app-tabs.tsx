import { NativeTabs } from 'expo-router/native-tabs';
import { useColorScheme } from 'react-native';

import { getThemeColors, hexAlpha, tokens } from '@/constants/theme';

export default function AppTabs() {
  const scheme = useColorScheme();
  const colors = getThemeColors(scheme === 'dark' ? 'dark' : 'light');

  return (
    <NativeTabs
      backgroundColor={colors.background.default}
      indicatorColor={hexAlpha(tokens.color.grey[500], 0.16)}
      labelStyle={{ selected: { color: colors.text.primary } }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require('@/assets/images/tabIcons/home.png')}
          renderingMode="template"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="explore">
        <NativeTabs.Trigger.Label>Explore</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require('@/assets/images/tabIcons/explore.png')}
          renderingMode="template"
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
