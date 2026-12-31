import { Platform, StyleSheet, Text, type TextProps } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'title' | 'small' | 'smallBold' | 'subtitle' | 'link' | 'linkPrimary' | 'code';
  themeColor?: 'text' | 'textSecondary';
};

const MONO = Platform.select({ ios: 'ui-monospace', default: 'monospace' }) as string;

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const { color } = useTheme();
  const textColor = themeColor === 'textSecondary' ? color.text.secondary : color.text.primary;
  // C-3: linkPrimary color sourced from design token, not hardcoded hex
  const linkPrimaryStyle = type === 'linkPrimary' ? { color: color.primary.main } : null;

  return <Text style={[{ color: textColor }, styles[type], linkPrimaryStyle, style]} {...rest} />;
}

const styles = StyleSheet.create({
  // C-1: fontFamily applied for all non-code variants
  small: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'PublicSans_500Medium',
    fontWeight: '500',
  },
  smallBold: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'PublicSans_700Bold',
    fontWeight: '700',
  },
  default: {
    fontSize: 16,
    lineHeight: 24,
    fontFamily: 'PublicSans_500Medium',
    fontWeight: '500',
  },
  title: {
    fontSize: 48,
    lineHeight: 52,
    fontFamily: 'Barlow_700Bold',
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 32,
    lineHeight: 44,
    fontFamily: 'Barlow_700Bold',
    fontWeight: '700',
  },
  link: {
    fontSize: 14,
    lineHeight: 30,
    fontFamily: 'PublicSans_500Medium',
  },
  linkPrimary: {
    fontSize: 14,
    lineHeight: 30,
    fontFamily: 'PublicSans_500Medium',
    // color applied dynamically above via color.primary.main (C-3)
  },
  code: {
    fontFamily: MONO,
    fontWeight: Platform.select<'700' | '500'>({ android: '700' }) ?? '500',
    fontSize: 12,
  },
});
