import type { BottomTabBarProps } from 'expo-router/tabs';
import { BottomTabBar } from 'expo-router/tabs';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';

export function WaiterTabBar(props: BottomTabBarProps) {
  const { color, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const height = tokens.spacing.unit * 7 + insets.bottom;
  const routeName = props.state.routes[props.state.index]?.name ?? '';

  if (routeName === 'success') return null;

  return (
    <View
      style={{
        backgroundColor: hexAlpha(color.background.paper, 0.82),
        bottom: 0,
        left: 0,
        position: 'absolute',
        right: 0,
      }}
    >
      <BottomTabBar
        {...props}
        style={{ backgroundColor: 'transparent', height }}
      />
    </View>
  );
}
