import { View, type ViewProps } from 'react-native';

import { hexAlpha, tokens } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type BgColorKey = 'background' | 'backgroundElement' | 'backgroundSelected';

export type ThemedViewProps = ViewProps & {
  type?: BgColorKey;
};

export function ThemedView({ style, type, ...otherProps }: ThemedViewProps) {
  const { color } = useTheme();

  let backgroundColor: string;
  if (type === 'backgroundElement') {
    backgroundColor = color.background.neutral;
  } else if (type === 'backgroundSelected') {
    backgroundColor = hexAlpha(tokens.color.grey[500], 0.16);
  } else {
    backgroundColor = color.background.default;
  }

  return <View style={[{ backgroundColor }, style]} {...otherProps} />;
}
