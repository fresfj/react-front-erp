/**
 * formSheet: pre-bill and session close.
 * Close still calls closeTableSession. Cash-closed checks unchanged.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import type { DiningTable, TableSession } from '@erp/core';
import { computeTableSessionTotals } from '@erp/core';

import type { AppPayOnDeliveryMethod } from '@/api/tables';
import {
  closeTableSession,
  subscribeOpenTableSessions,
  subscribeTables,
} from '@/api/tables';
import type { SessionOrderSummary } from '@/api/orders';
import { listSessionOrders } from '@/api/orders';
import type { WaiterProduct } from '@/api/products';
import { listActiveProducts } from '@/api/products';
import { useWaiterSession } from '@/auth/session';
import { FormSheetHeader } from '@/components/form-sheet-header';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { Button, Text } from '@/components/ui';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import type { LocaleKey } from '@/i18n';
import { SheetStatus } from '@/components/sheet-status';
import { useDismissFormSheet } from '@/hooks/use-dismiss-form-sheet';
import { canClosePreBill, hasSheetParams, resolveLiveTableSession } from '@/lib/form-sheet-nav';
import { loadReadCache } from '@/lib/read-cache';
import { firstSearchParam } from '@/lib/route-params';
import {
  productsForTableClose,
  productsLoadStateAfterFetch,
  shouldApplyCachedList,
  TABLE_WRITE_ERROR_KEYS,
  type ProductsLoadState,
} from '@/lib/table-menu';
import { mapWriteError } from '@/lib/write-error';
import { prepareTableDraftForSession } from '@/state/table-draft';

// ----------------------------------------------------------------------

function paymentLabelKey(method: AppPayOnDeliveryMethod): LocaleKey {
  if (method === 'pix') return 'tables.pix';
  if (method === 'credit_card') return 'tables.creditCard';
  if (method === 'debit_card') return 'tables.debitCard';
  return 'tables.cash';
}

// ----------------------------------------------------------------------

export default function PreBillScreen() {
  return (
    <SheetAuthGate>
      <PreBillBody />
    </SheetAuthGate>
  );
}

function PreBillBody() {
  const params = useLocalSearchParams<{
    sessionId?: string | string[];
    tableId?: string | string[];
  }>();
  const tableId = firstSearchParam(params.tableId);
  const sessionId = firstSearchParam(params.sessionId);
  const { enterpriseId, user } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const cashClosed = useCashClosed(enterpriseId);

  const [table, setTable] = useState<DiningTable | null>(null);
  const [tablesReady, setTablesReady] = useState(false);
  const [sessions, setSessions] = useState<TableSession[]>([]);
  const [sessionsReady, setSessionsReady] = useState(false);
  const [products, setProducts] = useState<WaiterProduct[]>([]);
  const [productsState, setProductsState] = useState<ProductsLoadState>('loading');
  const [sessionOrders, setSessionOrders] = useState<SessionOrderSummary[]>([]);
  const [loadedSessionId, setLoadedSessionId] = useState('');
  const [errorSessionId, setErrorSessionId] = useState('');
  const [includeServiceFee, setIncludeServiceFee] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<AppPayOnDeliveryMethod>('cash');
  const [closingSession, setClosingSession] = useState(false);

  const unsubTables = useRef<(() => void) | null>(null);
  const unsubSessions = useRef<(() => void) | null>(null);
  const liveProductsSettled = useRef(false);
  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);

  const tableSessions = sessions.filter((s) => s.tableId === tableId);
  const preBillSession = resolveLiveTableSession(sessions, tableId, sessionId);
  const ordersLoaded = Boolean(sessionId) && loadedSessionId === sessionId;
  const ordersError = Boolean(sessionId) && errorSessionId === sessionId;
  const loadingOrders = Boolean(sessionId) && !ordersLoaded && !ordersError;

  useEffect(() => {
    if (sessionId) prepareTableDraftForSession(tableId, sessionId);
  }, [sessionId, tableId]);

  useEffect(() => {
    if (!enterpriseId) return undefined;

    liveProductsSettled.current = false;

    loadReadCache<WaiterProduct[]>(enterpriseId, 'products')
      .then((cached) => {
        if (!shouldApplyCachedList(liveProductsSettled.current) || !cached) return;
        setProducts((current) =>
          shouldApplyCachedList(liveProductsSettled.current)
            ? productsForTableClose(cached)
            : current
        );
      })
      .catch(() => {});

    listActiveProducts(enterpriseId)
      .then((prods) => {
        liveProductsSettled.current = true;
        setProducts(productsForTableClose(prods));
        setProductsState(productsLoadStateAfterFetch({ ok: true }));
      })
      .catch(() => {
        liveProductsSettled.current = true;
        setProductsState(productsLoadStateAfterFetch({ ok: false }));
      });

    unsubTables.current = subscribeTables(enterpriseId, (rows) => {
      setTable(rows.find((row) => row.id === tableId) ?? null);
      setTablesReady(true);
    });
    unsubSessions.current = subscribeOpenTableSessions(enterpriseId, (rows) => {
      setSessions(rows);
      setSessionsReady(true);
    });

    return () => {
      unsubTables.current?.();
      unsubSessions.current?.();
    };
  }, [enterpriseId, tableId]);

  useEffect(() => {
    if (!enterpriseId || !sessionId) {
      return undefined;
    }
    let cancelled = false;
    listSessionOrders(enterpriseId, sessionId)
      .then((orders) => {
        if (cancelled) return;
        setSessionOrders(orders);
        setLoadedSessionId(sessionId);
        setErrorSessionId('');
      })
      .catch(() => {
        if (cancelled) return;
        setErrorSessionId(sessionId);
      });
    return () => {
      cancelled = true;
    };
  }, [enterpriseId, sessionId]);

  const close = useDismissFormSheet(tableId);

  const productsLoaded = productsState === 'ready';
  const productsError = productsState === 'error';

  const canClose = canClosePreBill({
    tableLoaded: Boolean(table),
    sessionResolved: Boolean(preBillSession),
    ordersLoaded,
    ordersError,
    productsLoaded,
    productsError,
  });

  const handleCloseSession = useCallback(async () => {
    if (!enterpriseId || !user || !preBillSession) return;
    if (!table) {
      Alert.alert(t('tables.notFound'));
      return;
    }
    if (
      !canClosePreBill({
        tableLoaded: Boolean(table),
        sessionResolved: Boolean(preBillSession),
        ordersLoaded,
        ordersError,
        productsLoaded,
        productsError,
      })
    ) {
      if (ordersError) Alert.alert(t('tables.error.ordersLoad'));
      else if (productsError) Alert.alert(t('tables.error.productsLoad'));
      return;
    }
    if (cashClosed) {
      Alert.alert(t('tables.error.cashClosed'));
      return;
    }

    const sessionLabel = preBillSession.customerName ?? t('tables.close');
    Alert.alert(
      t('tables.confirmClose'),
      `${t('tables.closingFor')} ${sessionLabel}?`,
      [
        { text: t('tables.cancel'), style: 'cancel' },
        {
          text: t('tables.confirm'),
          style: 'destructive',
          onPress: async () => {
            if (
              !canClosePreBill({
                tableLoaded: Boolean(table),
                sessionResolved: Boolean(preBillSession),
                ordersLoaded,
                ordersError,
                productsLoaded,
                productsError,
              })
            ) {
              return;
            }
            setClosingSession(true);
            try {
              const remaining = tableSessions.filter((s) => s.id !== preBillSession.id);
              await closeTableSession(enterpriseId, {
                table,
                session: preBillSession,
                remainingOpenSessions: remaining,
                sessionOrders,
                products: productsForTableClose(products),
                paymentMethod,
                includeServiceFee,
                closedByUid: user.uid,
                closedByEmail: user.email ?? undefined,
                closedByName: user.displayName ?? 'Garçom',
              });
              close();
            } catch (err) {
              Alert.alert(mapWriteError(err, t, TABLE_WRITE_ERROR_KEYS));
            } finally {
              setClosingSession(false);
            }
          },
        },
      ]
    );
  }, [
    enterpriseId,
    table,
    user,
    preBillSession,
    cashClosed,
    ordersLoaded,
    ordersError,
    productsLoaded,
    productsError,
    tableSessions,
    sessionOrders,
    products,
    paymentMethod,
    includeServiceFee,
    t,
    close,
    setClosingSession,
  ]);

  const preBillOrderTotals =
    sessionOrders.length > 0
      ? sessionOrders.map((o) => o.total)
      : preBillSession
        ? [preBillSession.subtotal]
        : [0];

  const { subtotal: pbSubtotal, serviceFeeAmount: pbFee, total: pbTotal } =
    computeTableSessionTotals({ orderTotals: preBillOrderTotals, includeServiceFee });

  if (!hasSheetParams({ sessionId, tableId }, ['sessionId'])) {
    return (
      <SheetStatus
        title={t('tables.preBill')}
        tableId={tableId}
        message={t('sheet.missingParams')}
        onClose={close}
      />
    );
  }

  if (!tablesReady) {
    return (
      <SheetStatus
        title={t('tables.preBill')}
        tableId={tableId}
        loading
        onClose={close}
      />
    );
  }

  if (!table) {
    return (
      <SheetStatus
        title={t('tables.preBill')}
        tableId={tableId}
        message={t('tables.notFound')}
        onClose={close}
      />
    );
  }

  if (sessionsReady && !preBillSession) {
    return (
      <SheetStatus
        title={t('tables.preBill')}
        tableId={tableId}
        message={t('tables.error.sessionRequired')}
        onClose={close}
      />
    );
  }

  if (productsError) {
    return (
      <SheetStatus
        title={t('tables.preBill')}
        tableId={tableId}
        message={t('tables.error.productsLoad')}
        onClose={close}
      />
    );
  }

  if (ordersError) {
    return (
      <SheetStatus
        title={t('tables.preBill')}
        tableId={tableId}
        message={t('tables.error.ordersLoad')}
        onClose={close}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <FormSheetHeader title={t('tables.preBill')} tableId={tableId} onClose={close} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {preBillSession && (
          <Text variant="body2" style={styles.preBillCustomer}>
            {preBillSession.customerName ?? '—'}
          </Text>
        )}

        {loadingOrders ? (
          <ActivityIndicator style={{ marginVertical: 24 }} color={color.primary.main} />
        ) : (
          <View>
            {sessionOrders.flatMap((o) => o.items).map((item, idx) => (
              <View key={idx} style={styles.preBillItemRow}>
                <Text variant="body2" style={styles.preBillItemName} numberOfLines={2}>
                  {item.qty}× {item.productName}
                </Text>
                <Text variant="body2" style={styles.preBillItemPrice}>
                  R$ {item.lineTotal.toFixed(2).replace('.', ',')}
                </Text>
              </View>
            ))}
            {sessionOrders.length === 0 && preBillSession && (
              <Text variant="body2" style={styles.preBillNoOrders}>
                {t('tables.subtotal')}: R$ {preBillSession.subtotal.toFixed(2).replace('.', ',')}
              </Text>
            )}
          </View>
        )}

        <View style={styles.divider} />

        <View style={styles.totalRow}>
          <Text variant="body2" style={styles.totalLabel}>
            {t('tables.subtotal')}
          </Text>
          <Text variant="body2" style={styles.totalValue}>
            R$ {pbSubtotal.toFixed(2).replace('.', ',')}
          </Text>
        </View>

        <View style={styles.feeToggleRow}>
          <Text variant="body2" style={styles.feeToggleLabel}>
            {t('tables.addServiceFee')}
          </Text>
          <Switch
            value={includeServiceFee}
            onValueChange={setIncludeServiceFee}
            trackColor={{ false: color.grey['300'], true: color.primary.main }}
            thumbColor={color.common.white}
          />
        </View>

        {includeServiceFee && (
          <View style={styles.totalRow}>
            <Text variant="body2" style={styles.totalLabel}>
              {t('tables.serviceFee')}
            </Text>
            <Text variant="body2" style={styles.totalValue}>
              R$ {pbFee.toFixed(2).replace('.', ',')}
            </Text>
          </View>
        )}

        <View style={[styles.totalRow, styles.grandTotalRow]}>
          <Text variant="h6" style={styles.grandTotalLabel}>
            {t('tables.total')}
          </Text>
          <Text variant="h6" style={styles.grandTotalValue}>
            R$ {pbTotal.toFixed(2).replace('.', ',')}
          </Text>
        </View>

        <View style={styles.divider} />

        <Text variant="subtitle2" style={styles.paymentLabel}>
          {t('tables.payment')}
        </Text>
        <View style={styles.paymentChips}>
          {(['cash', 'pix', 'credit_card', 'debit_card'] as AppPayOnDeliveryMethod[]).map(
            (method) => (
              <TouchableOpacity
                key={method}
                onPress={() => setPaymentMethod(method)}
                style={[
                  styles.paymentChip,
                  paymentMethod === method && styles.paymentChipSelected,
                ]}
              >
                <Text
                  variant="body2"
                  style={[
                    styles.paymentChipText,
                    paymentMethod === method && styles.paymentChipTextSelected,
                  ]}
                >
                  {t(paymentLabelKey(method))}
                </Text>
              </TouchableOpacity>
            )
          )}
        </View>

        <View style={{ marginTop: 16 }}>
          <Button
            label={t('tables.close')}
            onPress={handleCloseSession}
            color="error"
            size="large"
            loading={closingSession}
            disabled={closingSession || Boolean(cashClosed) || !canClose}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  return StyleSheet.create({
    body: {
      padding: 16,
      paddingBottom: 32,
    },
    container: {
      backgroundColor: color.background.paper,
      flex: 1,
    },
    divider: {
      backgroundColor: color.grey['300'],
      height: 1,
      marginVertical: 12,
    },
    feeToggleLabel: {
      color: color.text.secondary,
      flex: 1,
      fontSize: 14,
    },
    feeToggleRow: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    grandTotalLabel: {
      color: color.text.primary,
      fontSize: 17,
      fontWeight: '700',
    },
    grandTotalRow: {
      marginTop: 4,
    },
    grandTotalValue: {
      color: color.text.primary,
      fontSize: 17,
      fontWeight: '700',
    },
    paymentChip: {
      alignItems: 'center',
      backgroundColor: color.background.neutral,
      borderColor: color.grey['300'],
      borderRadius: 8,
      borderWidth: 1,
      justifyContent: 'center',
      marginBottom: 6,
      marginRight: 6,
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    paymentChipSelected: {
      backgroundColor: color.primary.lighter,
      borderColor: color.primary.main,
    },
    paymentChipText: {
      color: color.text.secondary,
      fontSize: 13,
      fontWeight: '500',
    },
    paymentChipTextSelected: {
      color: color.primary.dark,
      fontWeight: '700',
    },
    paymentChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      marginBottom: 4,
    },
    paymentLabel: {
      color: color.text.secondary,
      fontSize: 14,
      fontWeight: '600',
      marginBottom: 10,
      marginTop: 4,
    },
    preBillCustomer: {
      color: color.text.secondary,
      fontSize: 13,
      marginBottom: 8,
    },
    preBillItemName: {
      color: color.text.secondary,
      flex: 1,
      fontSize: 13,
      paddingRight: 8,
    },
    preBillItemPrice: {
      color: color.text.primary,
      fontSize: 13,
      fontWeight: '600',
    },
    preBillItemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    preBillNoOrders: {
      color: color.text.disabled,
      fontSize: 13,
    },
    totalLabel: {
      color: color.text.secondary,
      fontSize: 14,
    },
    totalRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    totalValue: {
      color: color.text.secondary,
      fontSize: 14,
      fontWeight: '600',
    },
  });
}
