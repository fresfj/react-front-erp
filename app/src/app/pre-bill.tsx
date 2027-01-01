/**
 * formSheet: pre-bill and session settlement.
 * Each confirmation calls settleTableSessionPayment; a partial keeps the sheet open.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { DiningTable, TableSession, TableSplitMode } from '@erp/core';
import {
  computeSliceCharge,
  computeTableSessionTotals,
  roundMoney,
  sessionRemainingCharge,
  tableItemKey,
} from '@erp/core';

import type { AppPayOnDeliveryMethod } from '@/api/tables';
import { settleTableSessionPayment, subscribeOpenTableSessions, subscribeTables } from '@/api/tables';
import type { SessionOrderSummary } from '@/api/orders';
import { listSessionOrders } from '@/api/orders';
import type { WaiterProduct } from '@/api/products';
import { listActiveProducts } from '@/api/products';
import { useWaiterSession } from '@/auth/session';
import { FormSheetHeader } from '@/components/form-sheet-header';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { Alert, Button, Chip, Icon, Text, TextField } from '@/components/ui';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import type { LocaleKey } from '@/i18n';
import { SheetStatus } from '@/components/sheet-status';
import { useDismissFormSheet } from '@/hooks/use-dismiss-form-sheet';
import { hexAlpha } from '@/lib/color-alpha';
import { canClosePreBill, hasSheetParams, resolveLiveTableSession } from '@/lib/form-sheet-nav';
import { loadReadCache } from '@/lib/read-cache';
import { firstSearchParam } from '@/lib/route-params';
import { mapWriteError } from '@/lib/write-error';
import {
  productsForTableClose,
  productsLoadStateAfterFetch,
  shouldApplyCachedList,
  TABLE_WRITE_ERROR_KEYS,
  type ProductsLoadState,
} from '@/lib/table-menu';
import { DEFAULT_WAITER_INCLUDE_SERVICE_FEE } from '@/lib/table-session-amount';
import { bindPaymentSelectSession, unbindPaymentSelectSession } from '@/state/payment-select-session';
import { prepareTableDraftForSession } from '@/state/table-draft';

// ----------------------------------------------------------------------

const SPLIT_OPTIONS: {
  hintKey: LocaleKey;
  labelKey: LocaleKey;
  mode: TableSplitMode;
}[] = [
  { mode: 'full', labelKey: 'tables.split.full', hintKey: 'tables.split.fullHint' },
  { mode: 'items', labelKey: 'tables.split.items', hintKey: 'tables.split.itemsHint' },
  { mode: 'people', labelKey: 'tables.split.people', hintKey: 'tables.split.peopleHint' },
  { mode: 'custom', labelKey: 'tables.split.custom', hintKey: 'tables.split.customHint' },
];

const SETTLE_WRITE_ERROR_KEYS = {
  ...TABLE_WRITE_ERROR_KEYS,
  generic: 'tables.error.settle' as const,
  aborted: 'tables.error.aborted' as const,
};

function paymentLabelKey(method: AppPayOnDeliveryMethod): LocaleKey {
  if (method === 'pix') return 'tables.pix';
  if (method === 'credit_card') return 'tables.creditCard';
  if (method === 'debit_card') return 'tables.debitCard';
  return 'tables.cash';
}

function formatMoney(value: number): string {
  return `R$ ${value.toFixed(2).replace('.', ',')}`;
}

function parseMoneyInput(raw: string): number {
  const parsed = Number(String(raw).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : NaN;
}

function isRateLimitError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code ?? '').toLowerCase();
  const message = String((error as { message?: unknown }).message ?? '').toLowerCase();
  return code.includes('resource-exhausted') || message.includes('resource-exhausted');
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
  const router = useRouter();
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
  const [, setProducts] = useState<WaiterProduct[]>([]);
  const [productsState, setProductsState] = useState<ProductsLoadState>('loading');
  const [sessionOrders, setSessionOrders] = useState<SessionOrderSummary[]>([]);
  const [loadedSessionId, setLoadedSessionId] = useState('');
  const [errorSessionId, setErrorSessionId] = useState('');
  const [includeServiceFee, setIncludeServiceFee] = useState(DEFAULT_WAITER_INCLUDE_SERVICE_FEE);
  const [paymentMethod, setPaymentMethod] = useState<AppPayOnDeliveryMethod>('cash');
  const [splitMode, setSplitMode] = useState<TableSplitMode>('full');
  const [selectedItemKeys, setSelectedItemKeys] = useState<Record<string, boolean>>({});
  const [peopleCount, setPeopleCount] = useState(2);
  const [customAmountStr, setCustomAmountStr] = useState('');
  const [closingSession, setClosingSession] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [sessionClosed, setSessionClosed] = useState(false);
  const [paymentRegistered, setPaymentRegistered] = useState(false);

  const unsubTables = useRef<(() => void) | null>(null);
  const unsubSessions = useRef<(() => void) | null>(null);
  const liveProductsSettled = useRef(false);
  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);

  const preBillSession = resolveLiveTableSession(sessions, tableId, sessionId);
  const ordersLoaded = Boolean(sessionId) && loadedSessionId === sessionId;
  const ordersError = Boolean(sessionId) && errorSessionId === sessionId;
  const loadingOrders = Boolean(sessionId) && !ordersLoaded && !ordersError;

  useEffect(() => {
    if (sessionId) prepareTableDraftForSession(tableId, sessionId);
  }, [sessionId, tableId]);

  useEffect(() => () => unbindPaymentSelectSession(), []);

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

  const preBillOrderTotals =
    sessionOrders.length > 0
      ? sessionOrders.map((o) => o.total)
      : preBillSession
        ? [preBillSession.subtotal]
        : [0];

  const { subtotal: pbSubtotal } = computeTableSessionTotals({
    orderTotals: preBillOrderTotals,
    includeServiceFee,
  });

  const remainingSubtotal =
    typeof preBillSession?.remainingSubtotal === 'number'
      ? preBillSession.remainingSubtotal
      : pbSubtotal;
  const amountPaid = Number(preBillSession?.amountPaid || 0);
  const remainingCharge = sessionRemainingCharge(remainingSubtotal, includeServiceFee);
  const billTotal = sessionRemainingCharge(pbSubtotal, includeServiceFee);

  const paidItemKeys = (preBillSession?.paidItemKeys || []).map(String);
  const paidKeySet = new Set(paidItemKeys);

  const flatItems = sessionOrders.flatMap((order) =>
    order.items.map((item, idx) => ({
      key: tableItemKey(order.id, idx),
      lineTotal: Number(item.lineTotal || 0),
      productName: item.productName,
      qty: Number(item.qty || 1),
    }))
  );

  const selectedKeys = Object.keys(selectedItemKeys).filter(
    (key) => selectedItemKeys[key] && !paidKeySet.has(key)
  );

  const selectedItemSubtotal = roundMoney(
    flatItems.reduce(
      (acc, item) => (selectedKeys.includes(item.key) ? acc + item.lineTotal : acc),
      0
    )
  );

  const peopleSplitLocked = typeof preBillSession?.peopleSplitCount === 'number';
  const effectivePeopleCount = peopleSplitLocked
    ? Number(preBillSession?.peopleSplitCount)
    : peopleCount;
  const peopleSharesPaid = Number(preBillSession?.peopleSharesPaid || 0);
  const unpaidPeopleShares = Math.max(0, effectivePeopleCount - peopleSharesPaid);

  const parsedCustom = parseMoneyInput(customAmountStr);
  const customWithinMax =
    Number.isFinite(parsedCustom) && parsedCustom > 0 && parsedCustom - remainingCharge <= 0.001;

  const slice = computeSliceCharge({
    mode: splitMode,
    remainingSubtotal,
    includeServiceFee,
    selectedItemSubtotal: splitMode === 'items' ? selectedItemSubtotal : undefined,
    unpaidPeopleShares: splitMode === 'people' ? unpaidPeopleShares : undefined,
    customAmount: splitMode === 'custom' ? parsedCustom : undefined,
  });

  const sliceZerosRemaining =
    Boolean(slice) && remainingSubtotal - Number(slice?.sliceSubtotal || 0) <= 0.001;
  const paymentSubtotal = slice ? slice.sliceSubtotal : 0;
  const paymentFee = slice ? slice.serviceFeeAmount : 0;
  const paymentCharge = slice ? slice.chargeAmount : 0;

  const canSettle =
    canClose &&
    Boolean(slice) &&
    remainingSubtotal > 0 &&
    (splitMode !== 'custom' || customWithinMax) &&
    (splitMode !== 'people' || (effectivePeopleCount >= 2 && effectivePeopleCount <= 20));

  const handleSettle = async () => {
    if (!enterpriseId || !user || !preBillSession || closingSession) return;
    if (!table) {
      setCloseError(t('tables.notFound'));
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
      if (ordersError) setCloseError(t('tables.error.ordersLoad'));
      else if (productsError) setCloseError(t('tables.error.productsLoad'));
      return;
    }
    if (cashClosed) {
      setCloseError(t('tables.error.cashClosed'));
      return;
    }
    if (!slice || remainingSubtotal <= 0) {
      setCloseError(t('tables.error.settle'));
      return;
    }
    if (splitMode === 'custom' && !customWithinMax) {
      setCloseError(t('tables.error.settle'));
      return;
    }

    setCloseError('');
    setPaymentRegistered(false);
    setClosingSession(true);
    try {
      const result = await settleTableSessionPayment(enterpriseId, {
        sessionId: preBillSession.id,
        splitMode,
        paymentMethod,
        includeServiceFee,
        itemKeys: splitMode === 'items' ? selectedKeys : undefined,
        peopleCount: splitMode === 'people' ? effectivePeopleCount : undefined,
        customAmount: splitMode === 'custom' ? parsedCustom : undefined,
      });
      if (!result.sessionClosed) {
        setCloseError('');
        setPaymentRegistered(true);
        setSelectedItemKeys({});
        setCustomAmountStr('');
        return;
      }
      setSessionClosed(true);
      if (tableId) {
        router.replace({
          params: { tableId },
          pathname: '/(app)/table/[tableId]',
        });
        return;
      }
      close();
    } catch (err) {
      if (isRateLimitError(err)) {
        setCloseError(t('tables.error.rateLimit'));
        return;
      }
      setCloseError(mapWriteError(err, t, SETTLE_WRITE_ERROR_KEYS));
    } finally {
      setClosingSession(false);
    }
  };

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

  if (sessionsReady && !preBillSession && !sessionClosed) {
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
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboard}
      >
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
              {flatItems.map((item) => (
                <View key={item.key} style={styles.preBillItemRow}>
                  <Text variant="body2" style={styles.preBillItemName} numberOfLines={2}>
                    {item.qty}× {item.productName}
                  </Text>
                  {paidKeySet.has(item.key) ? (
                    <Chip color="success" label={t('tables.itemPaid')} />
                  ) : (
                    <Text variant="body2" style={styles.preBillItemPrice}>
                      {formatMoney(item.lineTotal)}
                    </Text>
                  )}
                </View>
              ))}
              {sessionOrders.length === 0 && preBillSession && (
                <Text variant="body2" style={styles.preBillNoOrders}>
                  {t('tables.subtotal')}: {formatMoney(preBillSession.subtotal)}
                </Text>
              )}
            </View>
          )}

          <View style={styles.divider} />

          <View style={styles.totalRow}>
            <Text variant="body2" style={styles.totalLabel}>
              {t('tables.billTotal')}
            </Text>
            <Text variant="body2" style={styles.totalValue}>
              {formatMoney(billTotal)}
            </Text>
          </View>

          <View style={styles.totalRow}>
            <Text variant="body2" style={styles.totalLabel}>
              {t('tables.amountPaid')}
            </Text>
            <Text variant="body2" style={styles.totalValue}>
              {formatMoney(amountPaid)}
            </Text>
          </View>

          <View style={styles.totalRow}>
            <Text variant="body2" style={styles.totalLabel}>
              {t('tables.remaining')}
            </Text>
            <Text variant="body2" style={styles.totalValue}>
              {formatMoney(remainingCharge)}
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

          <View style={styles.totalRow}>
            <Text variant="body2" style={styles.totalLabel}>
              {t('tables.subtotal')}
            </Text>
            <Text variant="body2" style={styles.totalValue}>
              {formatMoney(paymentSubtotal)}
            </Text>
          </View>

          {includeServiceFee && (
            <View style={styles.totalRow}>
              <Text variant="body2" style={styles.totalLabel}>
                {t('tables.serviceFee')}
              </Text>
              <Text variant="body2" style={styles.totalValue}>
                {formatMoney(paymentFee)}
              </Text>
            </View>
          )}

          <View style={[styles.totalRow, styles.grandTotalRow]}>
            <Text variant="h6" style={styles.grandTotalLabel}>
              {t('tables.thisPayment')}
            </Text>
            <Text variant="h6" style={styles.grandTotalValue}>
              {formatMoney(paymentCharge)}
            </Text>
          </View>

          <View style={styles.divider} />

          <Text variant="subtitle1" style={styles.whatYouPay}>
            {t('tables.whatYouPay')}
          </Text>

          {SPLIT_OPTIONS.map((option) => {
            const selected = splitMode === option.mode;
            return (
              <View
                key={option.mode}
                style={[
                  styles.splitCard,
                  {
                    backgroundColor: selected
                      ? hexAlpha(color.primary.main, tokens.color.action.selectedOpacity)
                      : color.background.paper,
                    borderColor: selected ? color.primary.main : color.grey['300'],
                    borderWidth: selected ? 2 : 1,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setSplitMode(option.mode)}
                  style={styles.splitHeader}
                >
                  <View style={{ flex: 1 }}>
                    <Text variant="subtitle2">{t(option.labelKey)}</Text>
                    <Text variant="caption" style={styles.splitHint}>
                      {t(option.hintKey)}
                    </Text>
                  </View>
                  {selected ? <Icon color={color.primary.main} name="check" size={20} /> : null}
                </Pressable>

                {option.mode === 'items' && selected ? (
                  <View style={styles.splitBody}>
                    {flatItems.map((item) => {
                      const paid = paidKeySet.has(item.key);
                      const checked = !paid && Boolean(selectedItemKeys[item.key]);
                      return (
                        <Pressable
                          key={item.key}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked, disabled: paid }}
                          disabled={paid}
                          onPress={() =>
                            setSelectedItemKeys((prev) => ({
                              ...prev,
                              [item.key]: !prev[item.key],
                            }))
                          }
                          style={[
                            styles.itemChoiceRow,
                            {
                              backgroundColor: checked
                                ? hexAlpha(color.primary.main, tokens.color.action.hoverOpacity)
                                : color.background.neutral,
                              opacity: paid ? tokens.color.action.disabledOpacity : 1,
                            },
                          ]}
                        >
                          {checked || paid ? (
                            <Icon color={color.primary.main} name="check" size={20} />
                          ) : (
                            <View style={styles.itemChoiceEmpty} />
                          )}
                          <Text
                            variant="body2"
                            numberOfLines={2}
                            style={[styles.itemChoiceName, { color: color.text.primary }]}
                          >
                            {item.qty}× {item.productName}
                          </Text>
                          {paid ? (
                            <Chip color="success" label={t('tables.itemPaid')} />
                          ) : (
                            <Text variant="body2" style={styles.preBillItemPrice}>
                              {formatMoney(item.lineTotal)}
                            </Text>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                {option.mode === 'people' && selected ? (
                  <View style={styles.splitBody}>
                    <View style={styles.stepperRow}>
                      <Pressable
                        accessibilityRole="button"
                        disabled={peopleSplitLocked || effectivePeopleCount <= 2}
                        onPress={() => setPeopleCount((current) => Math.max(2, current - 1))}
                        style={[
                          styles.stepperBtn,
                          {
                            borderColor: color.grey['300'],
                            opacity:
                              peopleSplitLocked || effectivePeopleCount <= 2
                                ? tokens.color.action.disabledOpacity
                                : 1,
                          },
                        ]}
                      >
                        <Icon color={color.text.primary} name="minus" size={20} />
                      </Pressable>
                      <Text variant="subtitle2">
                        {t('tables.peopleCount', { count: effectivePeopleCount })}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        disabled={peopleSplitLocked || effectivePeopleCount >= 20}
                        onPress={() => setPeopleCount((current) => Math.min(20, current + 1))}
                        style={[
                          styles.stepperBtn,
                          {
                            borderColor: color.grey['300'],
                            opacity:
                              peopleSplitLocked || effectivePeopleCount >= 20
                                ? tokens.color.action.disabledOpacity
                                : 1,
                          },
                        ]}
                      >
                        <Icon color={color.text.primary} name="plus" size={20} />
                      </Pressable>
                    </View>
                    {slice ? (
                      <Text variant="subtitle2" style={{ color: color.primary.main }}>
                        {formatMoney(slice.chargeAmount)}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {option.mode === 'custom' && selected ? (
                  <View style={styles.splitBody}>
                    <TextField
                      keyboardType="decimal-pad"
                      label={t('tables.customAmount')}
                      onChangeText={setCustomAmountStr}
                      placeholder="0,00"
                      value={customAmountStr}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}

          <View style={styles.divider} />

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              bindPaymentSelectSession({
                onSelect: setPaymentMethod,
                selected: paymentMethod,
              });
              router.push({
                params: tableId ? { tableId } : undefined,
                pathname: '/payment-select',
              });
            }}
            style={styles.paymentRow}
          >
            <Icon color={color.text.secondary} name="payment" size={20} />
            <View style={{ flex: 1 }}>
              <Text variant="subtitle2" style={{ color: color.text.primary }}>
                {t('tables.payment')}
              </Text>
              <Text variant="caption" style={{ color: color.text.secondary, marginTop: 2 }}>
                {t(paymentLabelKey(paymentMethod))}
              </Text>
            </View>
            <Icon color={color.text.secondary} name="chevron-right" size={20} />
          </Pressable>

          {paymentRegistered ? (
            <View style={{ marginBottom: 12 }}>
              <Alert severity="success">{t('tables.paymentRegistered')}</Alert>
            </View>
          ) : null}

          {closeError ? (
            <View style={{ marginBottom: 12 }}>
              <Alert severity="error">{closeError}</Alert>
            </View>
          ) : null}

          <View style={{ marginTop: 16 }}>
            <Button
              label={sliceZerosRemaining ? t('tables.close') : t('tables.registerPayment')}
              onPress={handleSettle}
              color={sliceZerosRemaining ? 'error' : 'primary'}
              size="large"
              loading={closingSession}
              disabled={closingSession || Boolean(cashClosed) || !canSettle}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  return StyleSheet.create({
    body: {
      padding: tokens.spacing.unit * 2,
      paddingBottom: tokens.spacing.unit * 4,
    },
    container: {
      backgroundColor: color.background.paper,
      flex: 1,
    },
    divider: {
      backgroundColor: color.grey['300'],
      height: 1,
      marginVertical: tokens.spacing.unit + 4,
    },
    feeToggleLabel: {
      color: color.text.secondary,
      flex: 1,
    },
    feeToggleRow: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: tokens.spacing.unit,
      minHeight: tokens.touch.min,
    },
    grandTotalLabel: {
      color: color.text.primary,
    },
    grandTotalRow: {
      marginTop: 4,
    },
    grandTotalValue: {
      color: color.text.primary,
    },
    itemChoiceEmpty: {
      height: 20,
      width: 20,
    },
    itemChoiceName: {
      flex: 1,
    },
    itemChoiceRow: {
      alignItems: 'center',
      borderRadius: tokens.radius.md,
      flexDirection: 'row',
      gap: tokens.spacing.unit,
      marginBottom: tokens.spacing.unit,
      minHeight: tokens.touch.min,
      paddingHorizontal: tokens.spacing.unit,
      paddingVertical: tokens.spacing.unit,
    },
    keyboard: {
      flex: 1,
    },
    paymentRow: {
      alignItems: 'center',
      backgroundColor: color.background.neutral,
      borderRadius: tokens.radius.md,
      flexDirection: 'row',
      gap: tokens.spacing.unit,
      marginBottom: 4,
      minHeight: tokens.touch.min,
      paddingHorizontal: tokens.spacing.unit * 2,
      paddingVertical: tokens.spacing.unit,
    },
    preBillCustomer: {
      color: color.text.secondary,
      marginBottom: tokens.spacing.unit,
    },
    preBillItemName: {
      color: color.text.secondary,
      flex: 1,
      paddingRight: tokens.spacing.unit,
    },
    preBillItemPrice: {
      color: color.text.primary,
    },
    preBillItemRow: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 6,
      minHeight: tokens.touch.min,
    },
    preBillNoOrders: {
      color: color.text.disabled,
    },
    splitBody: {
      borderTopColor: color.grey['300'],
      borderTopWidth: 1,
      marginTop: tokens.spacing.unit,
      paddingTop: tokens.spacing.unit,
    },
    splitCard: {
      borderRadius: tokens.radius.md,
      marginBottom: tokens.spacing.unit,
      padding: tokens.spacing.unit * 1.2,
    },
    splitHeader: {
      alignItems: 'center',
      flexDirection: 'row',
      minHeight: tokens.touch.min,
    },
    splitHint: {
      color: color.text.secondary,
      marginTop: 2,
    },
    stepperBtn: {
      alignItems: 'center',
      borderRadius: tokens.radius.md,
      borderWidth: 1,
      height: tokens.touch.min,
      justifyContent: 'center',
      width: tokens.touch.min,
    },
    stepperRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: tokens.spacing.unit * 2,
      justifyContent: 'space-between',
      marginBottom: tokens.spacing.unit,
    },
    totalLabel: {
      color: color.text.secondary,
    },
    totalRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    totalValue: {
      color: color.text.secondary,
    },
    whatYouPay: {
      color: color.text.primary,
      marginBottom: tokens.spacing.unit,
    },
  });
}
