import type { TextInputProps } from 'react-native';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useState } from 'react';

import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';

import { Icon } from './Icon';
import { Text } from './text';
import type { IconName } from './icon-map';

export type TextFieldProps = Omit<TextInputProps, 'value' | 'onChangeText' | 'editable'> & {
  value: string;
  onChangeText: (text: string) => void;
  label?: string;
  error?: string;
  helperText?: string;
  disabled?: boolean;
  rightIcon?: IconName;
  onRightIconPress?: () => void;
};

export function TextField({
  value,
  onChangeText,
  label,
  error,
  helperText,
  disabled = false,
  rightIcon,
  onRightIconPress,
  placeholder,
  style,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const { color, recipes, tokens } = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error
    ? color.error.main
    : focused
      ? color.text.primary
      : hexAlpha(color.grey['500'], recipes.input.borderAlpha);

  return (
    <View style={styles.container}>
      {label ? (
        <Text variant="caption" style={{ color: color.text.secondary, marginBottom: 8 }}>
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.row,
          {
            minHeight: recipes.input.minHeight,
            borderRadius: recipes.input.radius,
            borderWidth: 1,
            borderColor,
            opacity: disabled ? tokens.color.action.disabledOpacity : 1,
            paddingHorizontal: 16,
          },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={color.text.disabled}
          editable={!disabled}
          style={[
            styles.input,
            { fontSize: recipes.input.fontSize, color: color.text.primary },
            style,
          ]}
          {...rest}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
        />
        {rightIcon ? (
          <Pressable
            onPress={onRightIconPress}
            disabled={disabled}
            hitSlop={8}
            style={styles.iconHit}
            accessibilityRole="button"
          >
            <Icon name={rightIcon} color={color.text.secondary} />
          </Pressable>
        ) : null}
      </View>
      {error || helperText ? (
        <Text
          variant="caption"
          style={{ color: error ? color.error.main : color.text.secondary, marginTop: 8 }}
        >
          {error ?? helperText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, paddingVertical: 8 },
  iconHit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
