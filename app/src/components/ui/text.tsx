import type { ReactNode } from 'react';
import type { StyleProp, TextProps as RNTextProps, TextStyle } from 'react-native';
import { Text as RNText } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

export type TextVariant =
  | 'h4'
  | 'h5'
  | 'h6'
  | 'subtitle1'
  | 'subtitle2'
  | 'body1'
  | 'body2'
  | 'caption'
  | 'button';

export type TextProps = {
  variant: TextVariant;
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  numberOfLines?: RNTextProps['numberOfLines'];
  ellipsizeMode?: RNTextProps['ellipsizeMode'];
};

// ----------------------------------------------------------------------

type TypographyDef = {
  fontFamily: string;
  fontWeight?: TextStyle['fontWeight'];
};

const TYPOGRAPHY_MAP: Record<TextVariant, TypographyDef> = {
  h4: { fontFamily: 'PublicSans_700Bold' },
  h5: { fontFamily: 'PublicSans_700Bold' },
  h6: { fontFamily: 'PublicSans_700Bold' },
  subtitle1: { fontFamily: 'PublicSans_600SemiBold' },
  subtitle2: { fontFamily: 'PublicSans_600SemiBold' },
  body1: { fontFamily: 'PublicSans_400Regular' },
  body2: { fontFamily: 'PublicSans_400Regular' },
  caption: { fontFamily: 'PublicSans_400Regular' },
  button: { fontFamily: 'PublicSans_700Bold' },
};

// ----------------------------------------------------------------------

export function Text({
  variant,
  children,
  style,
  numberOfLines,
  ellipsizeMode,
}: TextProps) {
  const { color, tokens } = useTheme();

  const { fontFamily } = TYPOGRAPHY_MAP[variant];
  const fontSize = tokens.typography.scale[variant];

  return (
    <RNText
      ellipsizeMode={ellipsizeMode}
      numberOfLines={numberOfLines}
      style={[
        {
          fontFamily,
          fontSize,
          color: color.text.primary,
        },
        style,
      ]}
    >
      {children}
    </RNText>
  );
}
