import { ActivityIndicator, Platform, Pressable, StyleSheet, Text } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';

// ----------------------------------------------------------------------

export type ButtonVariant = 'contained' | 'outlined' | 'text' | 'soft';
export type ButtonColor = 'primary' | 'inherit' | 'error';
export type ButtonSize = 'small' | 'medium' | 'large';

export type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  color?: ButtonColor;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
};

// ----------------------------------------------------------------------

export function Button({
  label,
  onPress,
  variant = 'contained',
  color: colorProp = 'primary',
  size = 'medium',
  disabled = false,
  loading = false,
}: ButtonProps) {
  const { color, tokens, recipes } = useTheme();

  const palette =
    colorProp === 'error'
      ? color.error
      : colorProp === 'primary'
        ? color.primary
        : null;

  const mainColor = palette?.main ?? color.text.primary;
  const contrastColor = palette?.contrastText ?? color.background.paper;

  const height = Math.max(recipes.button.height[size], recipes.button.minTouch);

  const paddingX =
    variant === 'text'
      ? recipes.button.paddingX.text[size]
      : recipes.button.paddingX.contained[size];

  const isDisabled = disabled || loading;

  function getContainerStyle() {
    if (variant === 'contained') return { backgroundColor: mainColor };
    if (variant === 'outlined') return { borderWidth: 1, borderColor: hexAlpha(mainColor, 0.48) };
    if (variant === 'soft') return { backgroundColor: hexAlpha(mainColor, 0.16) };
    return {};
  }

  const labelColor = variant === 'contained' ? contrastColor : mainColor;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      android_ripple={Platform.OS === 'android' ? { color: hexAlpha(mainColor, 0.16) } : undefined}
      style={({ pressed }) => [
        styles.base,
        getContainerStyle(),
        {
          height,
          paddingHorizontal: paddingX,
          borderRadius: recipes.button.radius,
          opacity: isDisabled
            ? tokens.color.action.disabledOpacity
            : pressed && Platform.OS === 'ios'
              ? 0.8
              : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={labelColor} size="small" />
      ) : (
        <Text
          style={[
            styles.label,
            {
              color: labelColor,
              fontSize: recipes.button.fontSize,
              fontFamily: 'PublicSans_700Bold',
            },
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  label: {
    // size / color set dynamically
  },
});
