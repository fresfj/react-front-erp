/**
 * app/src/app/(app)/index.tsx
 *
 * Mesas (Tables) screen — Task 10.
 * Subscribes to live tables + open sessions; groups by area;
 * hydrates from read-cache for offline resilience.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, SectionList, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DiningTable, TableSession } from '@erp/core';

import { subscribeOpenTableSessions, subscribeTables } from '@/api/tables';
import { useTheme } from '@/hooks/use-theme';
import { useWaiterSession } from '@/auth/session';
import { CashBanner } from '@/components/cash-banner';
import { TableCard } from '@/components/table-card';
import { Icon, Text } from '@/components/ui';
import { useI18n } from '@/i18n';
import { loadReadCache } from '@/lib/read-cache';
import { sumTableOpenCharge } from '@/lib/table-session-amount';

// ----------------------------------------------------------------------

type AreaSection = {
  area: string;
  data: DiningTable[][];
};

const NUM_COLS = 2;

/** Split a flat array into rows of numCols for SectionList data */
function toRows<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += NUM_COLS) {
    rows.push(items.slice(i, i + NUM_COLS));
  }
  return rows;
}

// ----------------------------------------------------------------------

export default function MesasScreen() {
  const { enterpriseId } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const tabPad = tokens.spacing.unit * 7 + insets.bottom;
  const topPad = insets.top;
  const styles = useMemo(() => createStyles(color), [color]);
  const router = useRouter();

  const [tables, setTables] = useState<DiningTable[]>([]);
  const [sessions, setSessions] = useState<TableSession[]>([]);
  const [loading, setLoading] = useState(true);

  const unsubTables = useRef<(() => void) | null>(null);
  const unsubSessions = useRef<(() => void) | null>(null);

  // ---- bootstrap ----
  useEffect(() => {
    if (!enterpriseId) return;

    // Existing loading reset when the tenant subscription restarts.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep current hydrate/subscribe flow
    setLoading(true);

    // Offline hydrate
    Promise.all([
      loadReadCache<DiningTable[]>(enterpriseId, 'tables'),
      loadReadCache<TableSession[]>(enterpriseId, 'sessions'),
    ])
      .then(([cachedTables, cachedSessions]) => {
        if (cachedTables && cachedTables.length > 0) {
          setTables(cachedTables.filter((row) => row.active));
          setLoading(false);
        }
        if (cachedSessions) setSessions(cachedSessions);
      })
      .catch(() => {});

    // Live subscriptions
    unsubTables.current = subscribeTables(enterpriseId, (rows) => {
      setTables(rows.filter((row) => row.active));
      setLoading(false);
    });

    unsubSessions.current = subscribeOpenTableSessions(enterpriseId, (rows) => {
      setSessions(rows);
    });

    return () => {
      unsubTables.current?.();
      unsubSessions.current?.();
    };
  }, [enterpriseId]);

  // ---- open sessions per table ----
  const sessionCountByTable = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      map.set(s.tableId, (map.get(s.tableId) ?? 0) + 1);
    }
    return map;
  }, [sessions]);

  const tableTotalByTable = useMemo(() => {
    const sessionsByTable = new Map<string, TableSession[]>();
    for (const session of sessions) {
      const list = sessionsByTable.get(session.tableId) ?? [];
      list.push(session);
      sessionsByTable.set(session.tableId, list);
    }
    const map = new Map<string, number>();
    for (const [tableId, tableSessions] of sessionsByTable) {
      map.set(tableId, sumTableOpenCharge(tableSessions));
    }
    return map;
  }, [sessions]);

  // ---- group by area ----
  const sections = useMemo<AreaSection[]>(() => {
    const areaMap = new Map<string, DiningTable[]>();
    for (const table of tables) {
      const area = table.area?.trim() || t('tables.area.default');
      const list = areaMap.get(area) ?? [];
      list.push(table);
      areaMap.set(area, list);
    }
    return Array.from(areaMap.entries()).map(([area, areaTableList]) => ({
      area,
      data: toRows(areaTableList),
    }));
  }, [tables, t]);

  // ---- navigate to table ----
  function handlePressTable(table: DiningTable) {
    router.push({ pathname: '/(app)/table/[tableId]', params: { tableId: table.id } });
  }

  // ---- loading ----
  if (loading && tables.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: topPad }]}>
        <CashBanner />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={color.primary.main} />
          <Text variant="body2" style={styles.loadingText}>
            {t('tables.loading')}
          </Text>
        </View>
      </View>
    );
  }

  // ---- empty state ----
  if (!loading && tables.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: topPad }]}>
        <CashBanner />
        <View style={styles.center}>
          <View style={styles.emptyIcon}>
            <Icon color={color.text.disabled} name="tables" size={48} />
          </View>
          <Text variant="h5" style={styles.emptyTitle}>
            {t('tabs.tables')}
          </Text>
          <Text variant="body2" style={styles.emptyNote}>
            {t('tables.sessions.none')}
          </Text>
        </View>
      </View>
    );
  }

  // ---- render grid ----
  return (
    <View style={[styles.container, { paddingTop: topPad }]}>
      <CashBanner />
      <SectionList<DiningTable[]>
        sections={sections}
        keyExtractor={(row, idx) => `row-${idx}-${row.map((t) => t.id).join(',')}`}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text variant="subtitle1" style={styles.sectionHeaderText}>
              {section.area}
            </Text>
          </View>
        )}
        renderItem={({ item: row }) => (
          <View style={styles.row}>
            {row.map((table) => (
              <View key={table.id} style={styles.cardWrapper}>
                <TableCard
                  table={table}
                  openSessionsCount={sessionCountByTable.get(table.id) ?? 0}
                  tableTotal={tableTotalByTable.get(table.id) ?? 0}
                  onPress={() => handlePressTable(table)}
                />
              </View>
            ))}
            {/* Fill empty slot in the last row when odd count */}
            {row.length < NUM_COLS &&
              Array.from({ length: NUM_COLS - row.length }).map((_, i) => (
                <View key={`empty-${i}`} style={styles.cardWrapper} />
              ))}
          </View>
        )}
        contentContainerStyle={[styles.list, { paddingBottom: tabPad }]}
      />
    </View>
  );
}

// ----------------------------------------------------------------------

type ThemeColor = ReturnType<typeof useTheme>['color'];

function createStyles(color: ThemeColor) {
  return StyleSheet.create({
    cardWrapper: {
      flex: 1,
    },
    center: {
      alignItems: 'center',
      flex: 1,
      justifyContent: 'center',
      padding: 24,
    },
    container: {
      backgroundColor: color.background.neutral,
      flex: 1,
    },
    emptyIcon: {
      marginBottom: 8,
    },
    emptyNote: {
      color: color.text.disabled,
      fontSize: 13,
      marginTop: 4,
      textAlign: 'center',
    },
    emptyTitle: {
      color: color.text.primary,
      fontSize: 20,
      fontWeight: '700',
    },
    list: {
      paddingBottom: 24,
      paddingHorizontal: 8,
      paddingTop: 8,
    },
    loadingText: {
      color: color.text.secondary,
      fontSize: 14,
      marginTop: 12,
    },
    row: {
      alignItems: 'stretch',
      flexDirection: 'row',
    },
    sectionHeader: {
      marginBottom: 8,
      marginTop: 16,
      paddingHorizontal: 16,
    },
    sectionHeaderText: {
      color: color.text.primary,
    },
  });
}
