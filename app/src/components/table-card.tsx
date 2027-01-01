/**
 * Dining table card: equal height, status colors for free, occupied, and
 * pending call, with readable totals so the waiter sees the open amount
 * at a glance.
 */

import type { DiningTable } from '@erp/core';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Card, Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { hexAlpha } from '@/lib/color-alpha';
import { resolveTableCardVisual } from '@/lib/table-card-visual';

// ----------------------------------------------------------------------

type Props = {
  table: DiningTable;
  openSessionsCount: number;
  tableTotal: number;
  onPress: () => void;
};

const CARD_MIN_HEIGHT = 168;
const BELL_SWING_DEG = 12;
const BELL_SWING_MS = 175;

function formatMoney(value: number) {
  return `R$ ${value.toFixed(2).replace('.', ',')}`;
}

function TableAlertBell({ color }: { color: string }) {
  const rotation = useSharedValue(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      rotation.value = 0;
      return undefined;
    }
    rotation.value = withRepeat(
      withSequence(
        withTiming(-BELL_SWING_DEG, { duration: BELL_SWING_MS, easing: Easing.inOut(Easing.quad) }),
        withTiming(BELL_SWING_DEG, { duration: BELL_SWING_MS * 2, easing: Easing.inOut(Easing.quad) }),
        withTiming(0, { duration: BELL_SWING_MS, easing: Easing.inOut(Easing.quad) })
      ),
      -1,
      false
    );
    return undefined;
  }, [reduceMotion, rotation]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <Animated.View style={animatedStyle}>
      <Icon color={color} name="alerts" size={20} />
    </Animated.View>
  );
}

// ----------------------------------------------------------------------

export function TableCard({ table, openSessionsCount, tableTotal, onPress }: Props) {
  const { t } = useI18n();
  const { color, tokens, scheme } = useTheme();
  const visual = resolveTableCardVisual({
    pendingAlertId: table.pendingAlert?.id,
    status: table.status,
    openSessionsCount,
    tableTotal,
  });
  const { hasAlert, isOccupied } = visual;
  const occupiedFill = scheme === 'dark' ? hexAlpha(color.warning.main, 0.16) : color.warning.lighter;
  const borderColor =
    visual.borderKind === 'alert'
      ? color.error.light
      : visual.borderKind === 'occupied'
        ? color.warning.light
        : color.success.light;
  const iconColor =
    visual.iconKind === 'alert'
      ? color.error.main
      : visual.iconKind === 'occupied'
        ? color.warning.main
        : color.success.main;
  const iconBoxBg =
    visual.iconKind === 'alert'
      ? color.error.lighter
      : visual.iconKind === 'occupied'
        ? occupiedFill
        : color.success.lighter;
  const totalColor = visual.totalKind === 'amount' ? color.text.primary : color.text.secondary;
  const totalBoxBg = isOccupied ? occupiedFill : color.background.neutral;

  return (
    <TouchableOpacity activeOpacity={0.75} onPress={onPress} style={styles.wrapper}>
      <Card
        style={[
          styles.card,
          {
            borderColor,
            borderWidth: 1.5,
            flex: 1,
          },
        ]}
      >
        <View style={styles.row}>
          <View
            style={[
              styles.iconBox,
              {
                backgroundColor: iconBoxBg,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Icon color={iconColor} name="tables" size={24} />
          </View>
          {hasAlert ? <TableAlertBell color={color.error.main} /> : null}
        </View>

        <Text numberOfLines={1} variant="h5" style={{ marginTop: tokens.spacing.unit }}>
          {t('tables.tableNumber', { number: table.number })}
        </Text>

        <Text
          numberOfLines={1}
          variant="caption"
          style={{ color: color.text.secondary, marginTop: 4, minHeight: 16 }}
        >
          {table.area?.trim() || t('tables.area.default')}
        </Text>

        <View
          style={[
            styles.totalBox,
            {
              backgroundColor: totalBoxBg,
                borderRadius: tokens.radius.md,
                borderWidth: hasAlert ? 1 : 0,
                borderColor: hasAlert ? color.error.light : 'transparent',
            },
          ]}
        >
          <Text variant="subtitle1" style={{ color: totalColor, fontWeight: '800' }}>
            {formatMoney(tableTotal)}
          </Text>
          <Text variant="caption" ellipsizeMode="tail" numberOfLines={1} style={{ color: color.text.secondary, minHeight: 16 }}>
            {openSessionsCount > 0
              ? tableTotal > 0
                ? `${openSessionsCount} ${t('tables.sessionCount')} · ${t('tables.totalWithFee')}`
                : `${openSessionsCount} ${t('tables.sessionCount')}`
              : ' '}
          </Text>
        </View>
      </Card>
    </TouchableOpacity>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minHeight: CARD_MIN_HEIGHT,
    padding: 16,
  },
  iconBox: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  totalBox: {
    justifyContent: 'center',
    marginTop: 12,
    minHeight: 56,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  wrapper: {
    flex: 1,
    margin: 8,
    minHeight: CARD_MIN_HEIGHT,
  },
});
