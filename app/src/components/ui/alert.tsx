import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

export type AlertSeverity = 'success' | 'info' | 'warning' | 'error';

export type AlertProps = {
  severity: AlertSeverity;
  children: ReactNode;
};

// ----------------------------------------------------------------------

export function Alert({ severity, children }: AlertProps) {
  const { scheme, color, recipes } = useTheme();

  const palette = {
    success: color.success,
    info: color.info,
    warning: color.warning,
    error: color.error,
  }[severity];

  const bgColor = scheme === 'dark' ? palette.darker : palette.lighter;
  const textColor = scheme === 'dark' ? palette.lighter : palette.darker;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: bgColor,
          borderRadius: recipes.alert.radius,
        },
      ]}
    >
      <Text style={[styles.text, { color: textColor }]}>{children}</Text>
    </View>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  container: {
    padding: 16,
    marginBottom: 8,
  },
  text: {
    fontFamily: 'PublicSans_400Regular',
    fontSize: 14,
  },
});
