/**
 * Full-screen success / error layout. Enter animation uses only opacity and scale.
 * Never renders a stack trace.
 */

import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Button, Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

export type StatusScreenVariant = 'success' | 'error';

export type StatusScreenProps = {
  variant: StatusScreenVariant;
  title: string;
  subtitle: string;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel: string;
  onSecondary: () => void;
};

const ENTER_MS = 280;
const ICON_CIRCLE = 80;

// ----------------------------------------------------------------------

export function StatusScreen({
  variant,
  title,
  subtitle,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
}: StatusScreenProps) {
  const { color, tokens } = useTheme();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.9);

  useEffect(() => {
    opacity.value = withTiming(1, { duration: ENTER_MS });
    scale.value = withTiming(1, { duration: ENTER_MS });
  }, [opacity, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const isSuccess = variant === 'success';
  const tone = isSuccess ? color.success : color.error;
  const iconName = isSuccess ? 'check' : 'alert-circle';

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: color.background.neutral,
          paddingHorizontal: tokens.spacing.unit * 3,
        },
      ]}
    >
      <Animated.View style={[styles.content, animatedStyle]}>
        <View
          style={[
            styles.circle,
            {
              backgroundColor: tone.main,
              marginBottom: tokens.spacing.unit * 3,
            },
          ]}
        >
          <Icon name={iconName} size={40} color={tone.contrastText} />
        </View>

        <Text variant="h4" style={styles.title}>
          {title}
        </Text>
        <Text
          variant="body2"
          style={{
            color: color.text.secondary,
            marginTop: tokens.spacing.unit,
            textAlign: 'center',
          }}
        >
          {subtitle}
        </Text>

        <View style={[styles.actions, { marginTop: tokens.spacing.unit * 3 }]}>
          <Button label={primaryLabel} onPress={onPrimary} />
          <Button
            label={secondaryLabel}
            onPress={onSecondary}
            variant="text"
            color="inherit"
          />
        </View>
      </Animated.View>
    </View>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  actions: {
    alignSelf: 'stretch',
    gap: 8,
  },
  circle: {
    alignItems: 'center',
    borderRadius: ICON_CIRCLE / 2,
    height: ICON_CIRCLE,
    justifyContent: 'center',
    width: ICON_CIRCLE,
  },
  content: {
    alignItems: 'center',
    width: '100%',
  },
  screen: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    textAlign: 'center',
  },
});
