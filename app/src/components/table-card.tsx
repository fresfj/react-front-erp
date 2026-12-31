/**
 * Dining table card: equal height, status by color, bell for pending call,
 * table total highlighted so the waiter sees the open amount at a glance.
 */

import type { DiningTable } from '@erp/core';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

import { Card, Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';

// ----------------------------------------------------------------------

type Props = {
  table: DiningTable;
  openSessionsCount: number;
  tableTotal: number;
  onPress: () => void;
};

const CARD_MIN_HEIGHT = 168;

function formatMoney(value: number) {
  return `R$ ${value.toFixed(2).replace('.', ',')}`;
}

// ----------------------------------------------------------------------

export function TableCard({ table, openSessionsCount, tableTotal, onPress }: Props) {
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const hasAlert = Boolean(table.pendingAlert?.id);
  const isOccupied = table.status === 'occupied' || openSessionsCount > 0;
  const iconColor = hasAlert
    ? color.error.main
    : isOccupied
      ? color.warning.main
      : color.success.main;
  const totalColor = isOccupied ? color.warning.darker : color.text.disabled;

  return (
    <TouchableOpacity activeOpacity={0.75} onPress={onPress} style={styles.wrapper}>
      <Card
        style={[
          styles.card,
          {
            borderColor: hasAlert
              ? color.error.light
              : isOccupied
                ? color.warning.light
                : color.success.light,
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
                backgroundColor: hasAlert
                  ? color.error.lighter
                  : isOccupied
                    ? color.warning.lighter
                    : color.success.lighter,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Icon color={iconColor} name="tables" size={24} />
          </View>
          {hasAlert ? <Icon color={color.error.main} name="alerts" size={20} /> : null}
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
              backgroundColor: isOccupied
                ? color.warning.lighter
                : color.background.neutral,
              borderRadius: tokens.radius.md,
            },
          ]}
        >
          <Text variant="subtitle1" style={{ color: totalColor, fontWeight: '800' }}>
            {formatMoney(tableTotal)}
          </Text>
          <Text variant="caption" style={{ color: color.text.secondary, minHeight: 16 }}>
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
    marginTop: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  wrapper: {
    flex: 1,
    margin: 8,
    minHeight: CARD_MIN_HEIGHT,
  },
});
