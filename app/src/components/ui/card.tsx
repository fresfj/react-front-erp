import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { Platform, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

export type CardProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

// ----------------------------------------------------------------------

export function Card({ children, style }: CardProps) {
  const { color, tokens, recipes } = useTheme();

  const shadowStyle: ViewStyle =
    Platform.OS === 'ios'
      ? {
          shadowColor: tokens.shadow.native.card.ios.shadowColor,
          shadowOffset: tokens.shadow.native.card.ios.shadowOffset,
          shadowOpacity: tokens.shadow.native.card.ios.shadowOpacity,
          shadowRadius: tokens.shadow.native.card.ios.shadowRadius,
        }
      : Platform.OS === 'android'
        ? { elevation: tokens.shadow.native.card.android.elevation }
        : {};

  return (
    <View
      style={[
        {
          borderRadius: recipes.card.radius,
          padding: recipes.card.padding,
          backgroundColor: color.background.paper,
        },
        shadowStyle,
        style,
      ]}
    >
      {children}
    </View>
  );
}
