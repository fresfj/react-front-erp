import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';

// ----------------------------------------------------------------------

export type ChipColor = 'success' | 'info' | 'warning' | 'error' | 'primary';

export type ChipProps = {
  label: string;
  color: ChipColor;
};

// ----------------------------------------------------------------------

export function Chip({ label, color: colorProp }: ChipProps) {
  const { scheme, color, recipes } = useTheme();

  const palette = {
    success: color.success,
    info: color.info,
    warning: color.warning,
    error: color.error,
    primary: color.primary,
  }[colorProp];

  const bgColor = hexAlpha(palette.main, recipes.chip.softAlpha);
  const textColor = scheme === 'dark' ? palette.light : palette.dark;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: bgColor,
          borderRadius: recipes.chip.radius,
        },
      ]}
    >
      <Text
        style={[
          styles.label,
          {
            color: textColor,
            fontFamily: 'PublicSans_500Medium',
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  container: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  label: {
    fontSize: 12,
  },
});
