import { Pressable } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';

export function SelectOptionRow({
  disabled,
  label,
  onPress,
  selected,
}: {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  selected: boolean;
}) {
  const { color, tokens } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled), selected }}
      disabled={disabled}
      onPress={onPress}
      style={{
        alignItems: 'center',
        backgroundColor: selected
          ? hexAlpha(color.primary.main, tokens.color.action.selectedOpacity)
          : color.background.paper,
        borderRadius: tokens.radius.md,
        flexDirection: 'row',
        marginBottom: tokens.spacing.unit,
        minHeight: tokens.touch.min,
        paddingHorizontal: tokens.spacing.unit * 2,
        paddingVertical: tokens.spacing.unit,
      }}
    >
      <Text variant="subtitle2" style={{ color: color.text.primary, flex: 1 }}>
        {label}
      </Text>
      {selected ? <Icon color={color.primary.main} name="check" size={20} /> : null}
    </Pressable>
  );
}
