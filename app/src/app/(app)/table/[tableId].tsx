/**
 * Table detail screen: sessions list. Open comanda, menu, and pre-bill
 * open as root formSheet routes. Cart/notes live in the in-memory draft.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { DiningTable, TableSession } from '@erp/core';

import {
  dismissTablePendingAlert,
  subscribeOpenTableSessions,
  subscribeTables,
} from '@/api/tables';
import { useWaiterSession } from '@/auth/session';
import { CashBanner } from '@/components/cash-banner';
import { Alert as UiAlert, Button, Text } from '@/components/ui';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { firstSearchParam } from '@/lib/route-params';
import { TABLE_WRITE_ERROR_KEYS } from '@/lib/table-menu';
import { mapWriteError } from '@/lib/write-error';
import { prepareTableDraftForSession } from '@/state/table-draft';

// ----------------------------------------------------------------------

export default function TableScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tableId?: string | string[] }>();
  const safeTableId = firstSearchParam(params.tableId);
  const { enterpriseId } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();

  const [allTables, setAllTables] = useState<DiningTable[]>([]);
  const [allSessions, setAllSessions] = useState<TableSession[]>([]);
  const [loading, setLoading] = useState(true);
  const cashClosed = useCashClosed(enterpriseId);

  const unsubTables = useRef<(() => void) | null>(null);
  const unsubSessions = useRef<(() => void) | null>(null);

  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);

  useEffect(() => {
    if (!enterpriseId) return undefined;

    // Existing loading reset when the tenant subscription restarts.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep current hydrate/subscribe flow
    setLoading(true);

    unsubTables.current = subscribeTables(enterpriseId, (rows) => {
      setAllTables(rows);
      setLoading(false);
    });

    unsubSessions.current = subscribeOpenTableSessions(enterpriseId, (rows) => {
      setAllSessions(rows);
    });

    return () => {
      unsubTables.current?.();
      unsubSessions.current?.();
    };
  }, [enterpriseId]);

  const table = allTables.find((tbl) => tbl.id === safeTableId) ?? null;
  const tableSessions = allSessions.filter((s) => s.tableId === safeTableId);

  const handleOpenMenu = useCallback(
    (session: TableSession) => {
      if (cashClosed) {
        Alert.alert(t('tables.error.cashClosed'));
        return;
      }
      prepareTableDraftForSession(safeTableId, session.id);
      router.push({
        params: { sessionId: session.id, tableId: safeTableId },
        pathname: '/table-menu',
      });
    },
    [cashClosed, t, router, safeTableId]
  );

  const handleOpenPreBill = useCallback(
    (session: TableSession) => {
      prepareTableDraftForSession(safeTableId, session.id);
      router.push({
        params: { sessionId: session.id, tableId: safeTableId },
        pathname: '/pre-bill',
      });
    },
    [router, safeTableId]
  );

  const handleAtendi = useCallback(async () => {
    if (!enterpriseId || !safeTableId || !table?.pendingAlert?.id) return;
    Alert.alert(t('tables.attend'), t('tables.attendConfirm'), [
      { text: t('tables.cancel'), style: 'cancel' },
      {
        text: t('tables.confirm'),
        onPress: async () => {
          try {
            await dismissTablePendingAlert(enterpriseId, safeTableId);
          } catch (err) {
            Alert.alert(mapWriteError(err, t, TABLE_WRITE_ERROR_KEYS));
          }
        },
      },
    ]);
  }, [enterpriseId, safeTableId, table, t]);

  if (loading && !table) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={color.primary.main} />
          <Text variant="body2" style={styles.loadingText}>
            {t('tables.loading')}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!table && !loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <Text variant="body1" style={styles.errorText}>
            {t('tables.notFound')}
          </Text>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtnFallback}>
            <Text variant="body1" style={styles.backBtnText}>
              ← {t('tables.back')}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const hasAlert = Boolean(table?.pendingAlert?.id);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text variant="h4" style={styles.backArrow}>
            ←
          </Text>
        </TouchableOpacity>
        <View style={styles.headerInfo}>
          <Text variant="h5" style={styles.headerTitle}>
            {t('tables.tableNumber', { number: table?.number ?? '' })}
          </Text>
          {table?.area ? (
            <Text variant="caption" style={styles.headerArea}>
              {table.area}
            </Text>
          ) : null}
        </View>
        {hasAlert && (
          <TouchableOpacity onPress={handleAtendi} style={styles.atendiBtn}>
            <Text variant="body2" style={styles.atendiBtnText}>
              {t('tables.attend')}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {hasAlert && (
        <UiAlert severity="error">{`🔔 ${t('tables.pendingAlert')}`}</UiAlert>
      )}

      <CashBanner />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <Text variant="subtitle2" style={styles.sectionTitle}>
          {t('tables.sessionCount')}
          {tableSessions.length > 0 ? ` (${tableSessions.length})` : ''}
        </Text>

        {tableSessions.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text variant="body2" style={styles.emptyText}>
              {t('tables.sessions.none')}
            </Text>
          </View>
        ) : (
          tableSessions.map((session) => (
            <View key={session.id} style={styles.sessionCard}>
              <View style={styles.sessionTop}>
                <View style={styles.sessionInfo}>
                  <Text variant="subtitle1" style={styles.sessionName}>
                    {session.customerName ?? '—'}
                  </Text>
                  {session.customerPhone ? (
                    <Text variant="caption" style={styles.sessionPhone}>
                      {session.customerPhone}
                    </Text>
                  ) : null}
                  <Text variant="body2" style={styles.sessionSubtotal}>
                    R$ {session.subtotal.toFixed(2).replace('.', ',')}
                  </Text>
                </View>
                <View style={styles.sessionButtons}>
                  <TouchableOpacity
                    onPress={() => handleOpenMenu(session)}
                    style={[styles.sessionBtn, styles.menuBtn, cashClosed && styles.disabledBtn]}
                    disabled={cashClosed}
                  >
                    <Text variant="body2" style={styles.sessionBtnText}>
                      {t('tables.menu')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleOpenPreBill(session)}
                    style={[styles.sessionBtn, styles.preBillBtn]}
                  >
                    <Text variant="body2" style={styles.sessionBtnText}>
                      {t('tables.preBill')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ))
        )}

        <Button
          label={`+ ${t('tables.open')}`}
          size="large"
          disabled={Boolean(cashClosed)}
          onPress={() => {
            if (cashClosed) {
              Alert.alert(t('tables.error.cashClosed'));
              return;
            }
            router.push({ pathname: '/open-comanda', params: { tableId: safeTableId } });
          }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  return StyleSheet.create({
    atendiBtn: {
      alignItems: 'center',
      backgroundColor: color.warning.lighter,
      borderColor: color.warning.main,
      borderRadius: 8,
      borderWidth: 1,
      justifyContent: 'center',
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    atendiBtnText: {
      color: color.warning.darker,
      fontSize: 13,
      fontWeight: '600',
    },
    backArrow: {
      color: color.primary.main,
      fontSize: 24,
      fontWeight: '300',
    },
    backBtn: {
      marginRight: 8,
      padding: 4,
    },
    backBtnFallback: {
      marginTop: 16,
    },
    backBtnText: {
      color: color.primary.main,
      fontSize: 15,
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
    disabledBtn: {
      opacity: 0.4,
    },
    emptyBox: {
      alignItems: 'center',
      backgroundColor: color.background.paper,
      borderRadius: 12,
      marginBottom: 16,
      padding: 24,
    },
    emptyText: {
      color: color.text.disabled,
      fontSize: 14,
    },
    errorText: {
      color: color.text.secondary,
      fontSize: 16,
      textAlign: 'center',
    },
    header: {
      alignItems: 'center',
      backgroundColor: color.background.paper,
      borderBottomColor: color.grey['300'],
      borderBottomWidth: 1,
      flexDirection: 'row',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    headerArea: {
      color: color.text.secondary,
      fontSize: 12,
      marginTop: 1,
    },
    headerInfo: {
      flex: 1,
    },
    headerTitle: {
      color: color.text.primary,
      fontSize: 18,
      fontWeight: '700',
    },
    loadingText: {
      color: color.text.secondary,
      fontSize: 14,
      marginTop: 12,
    },
    menuBtn: {
      backgroundColor: color.primary.lighter,
    },
    preBillBtn: {
      backgroundColor: color.success.lighter,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      padding: 16,
      paddingBottom: 32,
    },
    sectionTitle: {
      color: color.text.secondary,
      fontSize: 14,
      fontWeight: '600',
      marginBottom: 10,
      textTransform: 'uppercase',
    },
    sessionBtn: {
      alignItems: 'center',
      borderRadius: 8,
      justifyContent: 'center',
      marginLeft: 6,
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    sessionBtnText: {
      color: color.primary.dark,
      fontSize: 13,
      fontWeight: '600',
    },
    sessionButtons: {
      flexDirection: 'row',
      flexShrink: 0,
    },
    sessionCard: {
      backgroundColor: color.background.paper,
      borderRadius: 12,
      marginBottom: 10,
      padding: 16,
    },
    sessionInfo: {
      flex: 1,
    },
    sessionName: {
      color: color.text.primary,
      fontSize: 16,
      fontWeight: '600',
    },
    sessionPhone: {
      color: color.text.secondary,
      fontSize: 12,
      marginTop: 2,
    },
    sessionSubtotal: {
      color: color.text.secondary,
      fontSize: 14,
      marginTop: 4,
    },
    sessionTop: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
  });
}
