import { useEffect, type ReactNode } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';

const ANIM_MS = 180;

export function listPaddingTop(visible: boolean, overlayHeight: number, insetTop: number) {
  return visible ? overlayHeight : insetTop;
}

export function ChromeOverlay({
  children,
  onHeight,
  visible,
}: {
  children: ReactNode;
  onHeight: (height: number) => void;
  visible: boolean;
}) {
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(visible ? 1 : 0, { duration: ANIM_MS });
  }, [progress, visible]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * -24 }],
  }));

  return (
    <Animated.View
      onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      pointerEvents={visible ? 'auto' : 'none'}
      style={[
        {
          backgroundColor: hexAlpha(color.background.paper, 0.82),
          left: 0,
          paddingTop: insets.top,
          position: 'absolute',
          right: 0,
          top: 0,
          zIndex: 2,
        },
        animatedStyle,
      ]}
    >
      {children}
    </Animated.View>
  );
}
