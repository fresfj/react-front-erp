/**
 * Table detail screen: sessions list with kitchen order rows.
 * Open comanda, menu, and pre-bill open as root formSheet routes.
 * Cart/notes live in the in-memory draft.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DiningTable, TableSession } from '@erp/core';

import type { TableSessionOrder } from '@/api/orders';

import { deliverTableOrder, subscribeTableOrders } from '@/api/orders';
import {
  dismissTablePendingAlert,
  subscribeOpenTableSessions,
  subscribeTables,
} from '@/api/tables';
import { useWaiterSession } from '@/auth/session';
import { CashBanner } from '@/components/cash-banner';
import { ChromeOverlay, listPaddingTop } from '@/components/chrome-overlay';
import { Alert as UiAlert, Button, Icon, Text } from '@/components/ui';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useHideOnScroll } from '@/hooks/use-hide-on-scroll';
import { useNowTick } from '@/hooks/use-now-tick';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { formatAlertWaitLabel } from '@/lib/alert-wait-label';
import { formatPhoneBr } from '@/lib/phone-br';
import { firstSearchParam } from '@/lib/route-params';
import { TABLE_WRITE_ERROR_KEYS } from '@/lib/table-menu';
import {
  canDeliverTableOrder,
  needsDeliverConfirm,
  tableOrderStatusKey,
  visibleTableOrderItems,
} from '@/lib/table-order-status';
import { mapWriteError } from '@/lib/write-error';
import { openSessionChargeAmount } from '@/lib/table-session-amount';
import { prepareTableDraftForSession } from '@/state/table-draft';

// ----------------------------------------------------------------------

const ORDERS_LOAD_ERROR_KEYS = {
  noNetwork: TABLE_WRITE_ERROR_KEYS.noNetwork,
  generic: 'tables.error.ordersLoad' as const,
};

const DELIVER_ERROR_KEYS = {
  noNetwork: TABLE_WRITE_ERROR_KEYS.noNetwork,
  generic: 'tables.error.deliver' as const,
};

export default function TableScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tableId?: string | string[] }>();
  const safeTableId = firstSearchParam(params.tableId);
  const { enterpriseId } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const nowMs = useNowTick();
  const insets = useSafeAreaInsets();
  const [headerHeight, setHeaderHeight] = useState(tokens.spacing.unit * 8);
  const { onScrollY, visible } = useHideOnScroll('top');
  const tabPad = tokens.spacing.unit * 7 + insets.bottom;

  const [allTables, setAllTables] = useState<DiningTable[]>([]);
  const [allSessions, setAllSessions] = useState<TableSession[]>([]);
  const [orders, setOrders] = useState<TableSessionOrder[]>([]);
  const [ordersError, setOrdersError] = useState('');
  const [deliveringIds, setDeliveringIds] = useState<string[]>([]);
  const [deliverErrorBySession, setDeliverErrorBySession] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [attending, setAttending] = useState(false);
  const [attendError, setAttendError] = useState('');
  const cashClosed = useCashClosed(enterpriseId);

  const unsubTables = useRef<(() => void) | null>(null);
  const unsubSessions = useRef<(() => void) | null>(null);

  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);

  useEffect(() => {
    if (!enterpriseId) return undefined;

    // Existing loading reset when the tenant subscription restarts.
     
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
  const sessionIdsKey = tableSessions
    .map((s) => s.id)
    .sort()
    .join(',');

  useEffect(() => {
    if (!enterpriseId) {
       
      setOrders([]);
      setOrdersError('');
      return undefined;
    }

    const sessionIds = sessionIdsKey ? sessionIdsKey.split(',') : [];
    const unsub = subscribeTableOrders(
      enterpriseId,
      sessionIds,
      (rows) => {
        setOrders(rows);
        setOrdersError('');
      },
      (err) => {
        setOrders([]);
        setOrdersError(mapWriteError(err, t, ORDERS_LOAD_ERROR_KEYS));
      }
    );

    return unsub;
  }, [enterpriseId, sessionIdsKey, t]);

  const ordersBySession = useMemo(() => {
    const grouped = new Map<string, TableSessionOrder[]>();
    orders.forEach((order) => {
      const list = grouped.get(order.tableSessionId);
      if (list) list.push(order);
      else grouped.set(order.tableSessionId, [order]);
    });
    return grouped;
  }, [orders]);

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
    if (!enterpriseId || !safeTableId || !table?.pendingAlert?.id || attending) return;
    setAttending(true);
    setAttendError('');
    try {
      await dismissTablePendingAlert(enterpriseId, safeTableId);
    } catch (err) {
      setAttendError(mapWriteError(err, t, TABLE_WRITE_ERROR_KEYS));
    } finally {
      setAttending(false);
    }
  }, [attending, enterpriseId, safeTableId, table, t]);

  const handleDeliver = useCallback(
    async (sessionId: string, orderId: string) => {
      if (!enterpriseId || deliveringIds.includes(orderId)) return;
      setDeliveringIds((prev) => [...prev, orderId]);
      setDeliverErrorBySession((prev) => ({ ...prev, [sessionId]: '' }));
      try {
        await deliverTableOrder(enterpriseId, orderId);
      } catch (err) {
        setDeliverErrorBySession((prev) => ({
          ...prev,
          [sessionId]: mapWriteError(err, t, DELIVER_ERROR_KEYS),
        }));
      } finally {
        setDeliveringIds((prev) => prev.filter((id) => id !== orderId));
      }
    },
    [deliveringIds, enterpriseId, t]
  );

  if (loading && !table) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={color.primary.main} />
          <Text variant="body2" style={styles.loadingText}>
            {t('tables.loading')}
          </Text>
        </View>
      </View>
    );
  }

  if (!table && !loading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.center}>
          <Text variant="body1" style={styles.errorText}>
            {t('tables.notFound')}
          </Text>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtnFallback}>
            <Icon color={color.primary.main} name="chevron-left" size={24} />
            <Text variant="body1" style={styles.backBtnText}>
              {t('tables.back')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const hasAlert = Boolean(table?.pendingAlert?.id);
  const waitLabel = formatAlertWaitLabel(table?.pendingAlert?.createdAt, nowMs, t);

  return (
    <View style={styles.container}>
      <ChromeOverlay onHeight={setHeaderHeight} visible={visible}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={t('tables.back')}
          >
            <Icon color={color.primary.main} name="chevron-left" size={28} />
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
            <TouchableOpacity
              accessibilityRole="button"
              disabled={attending}
              onPress={() => {
                void handleAtendi();
              }}
              style={styles.atendiBtn}
            >
              <Text variant="body2" style={styles.atendiBtnText}>
                {t('tables.attend')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </ChromeOverlay>

      <ScrollView
        style={styles.scroll}
        onScroll={(event) => {
          onScrollY(event.nativeEvent.contentOffset.y);
        }}
        scrollEventThrottle={16}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom: tabPad,
            paddingTop:
              listPaddingTop(visible, headerHeight, insets.top) +
              (visible ? tokens.spacing.unit * 2 : 0),
          },
        ]}
      >
        {hasAlert && (
          <UiAlert severity="error">
            {waitLabel
              ? `${t('tables.pendingAlert')} · ${waitLabel}`
              : t('tables.pendingAlert')}
          </UiAlert>
        )}

        {attendError ? <UiAlert severity="error">{attendError}</UiAlert> : null}

        {ordersError ? <UiAlert severity="error">{ordersError}</UiAlert> : null}

        <CashBanner />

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
          tableSessions.map((session) => {
            const sessionOrders = ordersBySession.get(session.id) ?? [];
            const deliverError = deliverErrorBySession[session.id] ?? '';

            return (
              <View key={session.id} style={styles.sessionCard}>
                <View style={styles.sessionTop}>
                  <View style={styles.sessionInfo}>
                    <Text variant="subtitle1" style={styles.sessionName}>
                      {session.customerName ?? '—'}
                    </Text>
                    {session.customerPhone ? (
                      <Text variant="caption" style={styles.sessionPhone}>
                        {formatPhoneBr(session.customerPhone)}
                      </Text>
                    ) : null}
                    <Text variant="body2" style={styles.sessionSubtotal}>
                      R$ {openSessionChargeAmount(session).toFixed(2).replace('.', ',')}
                    </Text>
                  </View>
                  <View style={styles.sessionButtons}>
                    <View style={[styles.sessionBtnWrap, cashClosed && styles.disabledBtn]}>
                      <Button
                        label={t('tables.menu')}
                        size="small"
                        variant="soft"
                        disabled={Boolean(cashClosed)}
                        onPress={() => handleOpenMenu(session)}
                      />
                    </View>
                    <View style={styles.sessionBtnWrap}>
                      <Button
                        label={t('tables.preBill')}
                        size="small"
                        variant="soft"
                        color="inherit"
                        onPress={() => handleOpenPreBill(session)}
                      />
                    </View>
                  </View>
                </View>

                {deliverError ? <UiAlert severity="error">{deliverError}</UiAlert> : null}

                <View style={styles.ordersBlock}>
                  <Text variant="subtitle2" style={styles.ordersTitle}>
                    {t('tables.orders')}
                  </Text>
                  {sessionOrders.length === 0 ? (
                    <Text variant="body2" style={styles.ordersNone}>
                      {t('tables.orders.none')}
                    </Text>
                  ) : (
                    sessionOrders.map((order) => {
                      const { shown, extra } = visibleTableOrderItems(order.items);
                      const statusKey = tableOrderStatusKey(order.fulfillmentStatus);
                      const isReady = statusKey === 'tables.order.ready';
                      const delivering = deliveringIds.includes(order.id);

                      return (
                        <View key={order.id} style={styles.orderRow}>
                          <View style={styles.orderInfo}>
                            <Text variant="subtitle2" style={styles.orderCode}>
                              {`#${order.code}`}
                            </Text>
                            {shown.map((item, index) => (
                              <Text
                                key={`${order.id}-${index}`}
                                variant="body2"
                                style={styles.orderItem}
                              >
                                {`${item.qty} × ${item.productName}`}
                              </Text>
                            ))}
                            {extra > 0 ? (
                              <Text variant="caption" style={styles.orderItem}>
                                {t('tables.order.moreItems', { count: extra })}
                              </Text>
                            ) : null}
                            <Text
                              variant="caption"
                              style={[
                                styles.orderStatus,
                                isReady ? styles.orderStatusReady : null,
                              ]}
                            >
                              {t(statusKey)}
                            </Text>
                          </View>
                          {canDeliverTableOrder(order.fulfillmentStatus) ? (
                            <View style={styles.deliverWrap}>
                              <Button
                                label={t('tables.order.deliver')}
                                size="small"
                                variant="soft"
                                disabled={delivering}
                                loading={delivering}
                                onPress={() => {
                                  const runDeliver = () => {
                                    void handleDeliver(session.id, order.id);
                                  };
                                  if (!needsDeliverConfirm(order.fulfillmentStatus)) {
                                    runDeliver();
                                    return;
                                  }
                                  if (Platform.OS === 'web') {
                                    const ok = window.confirm(
                                      `${t('tables.order.deliverConfirmTitle')}\n${t('tables.order.deliverConfirm')}`
                                    );
                                    if (ok) runDeliver();
                                    return;
                                  }
                                  Alert.alert(
                                    t('tables.order.deliverConfirmTitle'),
                                    t('tables.order.deliverConfirm'),
                                    [
                                      { text: t('tables.order.deliverCancel'), style: 'cancel' },
                                      {
                                        text: t('tables.order.deliver'),
                                        onPress: runDeliver,
                                      },
                                    ]
                                  );
                                }}
                              />
                            </View>
                          ) : null}
                        </View>
                      );
                    })
                  )}
                </View>
              </View>
            );
          })
        )}

        <Button
          label={t('tables.open')}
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
    </View>
  );
}

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  const unit = tokens.spacing.unit;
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
    backBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 8,
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
    },
    backBtnFallback: {
      alignItems: 'center',
      flexDirection: 'row',
      marginTop: 16,
      minHeight: tokens.touch.min,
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
    deliverWrap: {
      justifyContent: 'center',
      marginLeft: unit,
      minHeight: tokens.touch.min,
    },
    disabledBtn: {
      opacity: 0.4,
    },
    emptyBox: {
      alignItems: 'center',
      backgroundColor: color.background.paper,
      borderRadius: tokens.radius.lg,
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
      backgroundColor: 'transparent',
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
    orderCode: {
      color: color.text.primary,
    },
    orderInfo: {
      flex: 1,
    },
    orderItem: {
      color: color.text.secondary,
      marginTop: unit,
    },
    orderRow: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      marginTop: unit,
    },
    orderStatus: {
      color: color.text.secondary,
      marginTop: unit,
    },
    orderStatusReady: {
      color: color.success.dark,
    },
    ordersBlock: {
      marginTop: unit * 2,
    },
    ordersNone: {
      color: color.text.disabled,
      marginTop: unit,
    },
    ordersTitle: {
      color: color.text.secondary,
      textTransform: 'uppercase',
    },
    sessionBtnWrap: {
      marginLeft: 8,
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
    sessionButtons: {
      flexDirection: 'row',
      flexShrink: 0,
    },
    sessionCard: {
      backgroundColor: color.background.paper,
      borderRadius: tokens.radius.lg,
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
