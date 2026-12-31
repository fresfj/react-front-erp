/**
 * app/src/components/table-card.tsx
 *
 * Displays a single dining table: number, area, status badge,
 * open session count and pending-alert highlight.
 */

import { StyleSheet, TouchableOpacity, View } from 'react-native';
import type { DiningTable } from '@erp/core';

import { Card, Chip, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import type { LocaleKey } from '@/i18n';
import type { ChipColor } from '@/components/ui';

// ----------------------------------------------------------------------

type Props = {
  table: DiningTable;
  openSessionsCount: number;
  onPress: () => void;
};

// ----------------------------------------------------------------------

const STATUS_COLOR: Record<string, ChipColor> = {
  available: 'success',
  occupied: 'info',
  closing: 'warning',
};

function statusKey(status: string): LocaleKey {
  if (status === 'occupied') return 'tables.status.occupied';
  if (status === 'closing') return 'tables.status.closing';
  return 'tables.status.available';
}

// ----------------------------------------------------------------------

export function TableCard({ table, openSessionsCount, onPress }: Props) {
  const { t } = useI18n();
  const { color } = useTheme();
  const hasAlert = Boolean(table.pendingAlert?.id);

  return (
    <TouchableOpacity activeOpacity={0.75} onPress={onPress} style={styles.wrapper}>
      <Card
        style={[
          styles.card,
          hasAlert && { borderColor: color.error.light, borderWidth: 2 },
        ]}
      >
        {/* Number + alert dot */}
        <View style={styles.row}>
          <Text variant="subtitle1">{t('tables.tableNumber', { number: table.number })}</Text>
          {hasAlert && <Text variant="caption">🔴</Text>}
        </View>

        {/* Area */}
        {table.area ? (
          <Text variant="caption" style={{ color: color.text.secondary, marginTop: 2 }}>
            {table.area}
          </Text>
        ) : null}

        {/* Status chip */}
        <View style={styles.chipWrapper}>
          <Chip
            label={t(statusKey(table.status))}
            color={STATUS_COLOR[table.status] ?? 'info'}
          />
        </View>

        {/* Alert label */}
        {hasAlert && (
          <View style={{ marginTop: 4 }}>
            <Chip label={`⚠️ ${t('tables.pendingAlert')}`} color="error" />
          </View>
        )}

        {/* Session count */}
        {openSessionsCount > 0 && (
          <Text variant="caption" style={{ color: color.text.secondary, marginTop: 4 }}>
            {openSessionsCount} {t('tables.sessionCount')}
          </Text>
        )}
      </Card>
    </TouchableOpacity>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  card: {
    padding: 14,
  },
  chipWrapper: {
    marginTop: 8,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  wrapper: {
    margin: 6,
  },
});
