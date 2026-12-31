/**
 * formSheet: table menu + cart. Cart/notes live in the in-memory draft so
 * they survive this route (and complements) unmounting the table screen.
 * Send still calls submitWaiterTableOrder, then the kitchen success route.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { DiningTable, TableSession } from '@erp/core';

import {
  subscribeOpenTableSessions,
  subscribeTables,
  submitWaiterTableOrder,
} from '@/api/tables';
import type { ComplementGroup } from '@/api/complements';
import { listComplementGroups } from '@/api/complements';
import type { WaiterProduct } from '@/api/products';
import { listActiveProducts } from '@/api/products';
import { useWaiterSession } from '@/auth/session';
import { FormSheetHeader } from '@/components/form-sheet-header';
import { MenuList } from '@/components/menu-list';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { SheetStatus } from '@/components/sheet-status';
import { Button, Text, TextField } from '@/components/ui';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useDismissFormSheet } from '@/hooks/use-dismiss-form-sheet';
import { useTableDraft } from '@/hooks/use-table-draft';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import {
  canSelectMenuProduct,
  groupsLoadStateAfterFetch,
  type GroupsLoadState,
} from '@/lib/complements-gate';
import {
  canSendKitchenOrder,
  hasSheetParams,
  resolveLiveTableSession,
} from '@/lib/form-sheet-nav';
import { formatPhoneBr, isCompletePhoneBr } from '@/lib/phone-br';
import { loadReadCache } from '@/lib/read-cache';
import { firstSearchParam } from '@/lib/route-params';
import { addProductToTableCart, changeTableCartQty } from '@/lib/table-cart';
import {
  canSelectLiveMenuProducts,
  productsLoadStateAfterFetch,
  shouldApplyCachedList,
  TABLE_WRITE_ERROR_KEYS,
  tableMenuProducts,
  type ProductsLoadState,
} from '@/lib/table-menu';
import { mapWriteError } from '@/lib/write-error';
import { clearTableDraft, prepareTableDraftForSession, setTableDraft } from '@/state/table-draft';

// ----------------------------------------------------------------------

export default function TableMenuScreen() {
  return (
    <SheetAuthGate>
      <TableMenuBody />
    </SheetAuthGate>
  );
}

function TableMenuBody() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    sessionId?: string | string[];
    tableId?: string | string[];
  }>();
  const tableId = firstSearchParam(params.tableId);
  const paramSessionId = firstSearchParam(params.sessionId);
  const { enterpriseId, user } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const cashClosed = useCashClosed(enterpriseId);
  const draft = useTableDraft(tableId);

  const [table, setTable] = useState<DiningTable | null>(null);
  const [tablesReady, setTablesReady] = useState(false);
  const [sessions, setSessions] = useState<TableSession[]>([]);
  const [sessionsReady, setSessionsReady] = useState(false);
  const [products, setProducts] = useState<WaiterProduct[]>([]);
  const [productsState, setProductsState] = useState<ProductsLoadState>('loading');
  const [complementGroups, setComplementGroups] = useState<ComplementGroup[]>([]);
  const [groupsState, setGroupsState] = useState<GroupsLoadState>('loading');
  const [sendingOrder, setSendingOrder] = useState(false);
  const [sessionPhoneDraft, setSessionPhoneDraft] = useState<{
    sessionId: string;
    value: string;
  } | null>(null);

  const unsubTables = useRef<(() => void) | null>(null);
  const unsubSessions = useRef<(() => void) | null>(null);
  const liveProductsSettled = useRef(false);
  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);

  const sessionId = paramSessionId;
  const menuSession = resolveLiveTableSession(sessions, tableId, sessionId);
  const sessionPhoneIncomplete =
    Boolean(menuSession) && !isCompletePhoneBr(menuSession?.customerPhone);
  const sessionPhoneFill =
    sessionPhoneDraft && sessionPhoneDraft.sessionId === menuSession?.id
      ? sessionPhoneDraft.value
      : formatPhoneBr(
          isCompletePhoneBr(menuSession?.customerPhone) ? '' : menuSession?.customerPhone
        );

  useEffect(() => {
    if (paramSessionId) {
      prepareTableDraftForSession(tableId, paramSessionId);
    }
  }, [paramSessionId, tableId]);

  useEffect(() => {
    if (!enterpriseId) return undefined;

    liveProductsSettled.current = false;

    loadReadCache<WaiterProduct[]>(enterpriseId, 'products')
      .then((cached) => {
        if (!shouldApplyCachedList(liveProductsSettled.current) || !cached) return;
        setProducts((current) =>
          shouldApplyCachedList(liveProductsSettled.current)
            ? tableMenuProducts(cached)
            : current
        );
      })
      .catch(() => {});

    listActiveProducts(enterpriseId)
      .then((prods) => {
        liveProductsSettled.current = true;
        setProducts(tableMenuProducts(prods));
        setProductsState(productsLoadStateAfterFetch({ ok: true }));
      })
      .catch(() => {
        liveProductsSettled.current = true;
        setProductsState(productsLoadStateAfterFetch({ ok: false }));
      });

    listComplementGroups(enterpriseId)
      .then((groups) => {
        setComplementGroups(groups);
        setGroupsState(groupsLoadStateAfterFetch({ ok: true }));
      })
      .catch(() => {
        setGroupsState(groupsLoadStateAfterFetch({ ok: false }));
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

  const close = useDismissFormSheet(tableId);

  const handleSelectProduct = useCallback(
    (product: WaiterProduct) => {
      if (!canSelectMenuProduct(groupsState) || !canSelectLiveMenuProducts(productsState)) {
        return;
      }
      const groups = complementGroups.filter(
        (g) => g.productIds.includes(product.id) && g.active
      );
      if (groups.length > 0) {
        router.push({
          params: { productId: product.id, tableId },
          pathname: '/complements',
        });
        return;
      }
      addProductToTableCart(tableId, product, []);
    },
    [complementGroups, groupsState, productsState, router, tableId]
  );

  const handleSendKitchen = useCallback(async () => {
    if (!enterpriseId || !user) return;
    if (!table) {
      Alert.alert(t('tables.notFound'));
      return;
    }
    if (!menuSession || !canSendKitchenOrder({ sessionId, sessionResolved: true })) {
      Alert.alert(t('tables.error.sessionRequired'));
      return;
    }
    if (draft.cart.length === 0) {
      Alert.alert(t('tables.error.cartEmpty'));
      return;
    }
    if (cashClosed) {
      Alert.alert(t('tables.error.cashClosed'));
      return;
    }
    if (!isCompletePhoneBr(menuSession.customerPhone) && !isCompletePhoneBr(sessionPhoneFill)) {
      Alert.alert(t('tables.error.phoneRequired'));
      return;
    }
    setSendingOrder(true);
    try {
      const submitItems = draft.cart.map(({ key: _key, ...rest }) => rest);
      await submitWaiterTableOrder(enterpriseId, {
        table,
        activeSession: menuSession,
        waiterUid: user.uid,
        waiterName: user.displayName ?? 'Garçom',
        items: submitItems,
        notes: draft.notes.trim() || undefined,
        customerPhone: isCompletePhoneBr(menuSession.customerPhone)
          ? undefined
          : sessionPhoneFill,
      });
      clearTableDraft(tableId);
      router.replace({
        params: { kind: 'table-order', tableId: table.id },
        pathname: '/(app)/success',
      });
    } catch (err) {
      Alert.alert(mapWriteError(err, t, TABLE_WRITE_ERROR_KEYS));
    } finally {
      setSendingOrder(false);
    }
  }, [
    enterpriseId,
    table,
    user,
    draft.cart,
    draft.notes,
    menuSession,
    sessionId,
    cashClosed,
    sessionPhoneFill,
    t,
    router,
    tableId,
    setSendingOrder,
  ]);

  const cartTotal = draft.cart.reduce((acc, item) => acc + item.lineTotal, 0);
  const title = menuSession?.customerName
    ? `${t('tables.menu')} · ${menuSession.customerName}`
    : t('tables.menu');
  const canSend = canSendKitchenOrder({
    sessionId,
    sessionResolved: Boolean(menuSession),
    tableLoaded: Boolean(table),
  });

  if (
    !hasSheetParams(
      { sessionId: paramSessionId, tableId },
      ['sessionId']
    )
  ) {
    return (
      <SheetStatus
        title={t('tables.menu')}
        tableId={tableId}
        message={t('sheet.missingParams')}
        onClose={close}
      />
    );
  }

  if (groupsState === 'error') {
    return (
      <SheetStatus
        title={title}
        tableId={tableId}
        message={t('tables.error.groupsLoad')}
        onClose={close}
      />
    );
  }

  if (productsState === 'error') {
    return (
      <SheetStatus
        title={title}
        tableId={tableId}
        message={t('tables.error.productsLoad')}
        onClose={close}
      />
    );
  }

  if (tablesReady && !table) {
    return (
      <SheetStatus
        title={t('tables.menu')}
        tableId={tableId}
        message={t('tables.notFound')}
        onClose={close}
      />
    );
  }

  if (sessionsReady && !menuSession) {
    return (
      <SheetStatus
        title={t('tables.menu')}
        tableId={tableId}
        message={t('tables.error.sessionRequired')}
        onClose={close}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <FormSheetHeader title={title} tableId={tableId} onClose={close} />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.body}
      >
        {sessionPhoneIncomplete ? (
          <View
            style={{
              paddingHorizontal: tokens.spacing.unit * 2,
              paddingTop: tokens.spacing.unit * 2,
            }}
          >
            <TextField
              label={t('tables.customerPhone')}
              value={sessionPhoneFill}
              onChangeText={(v) =>
                setSessionPhoneDraft({
                  sessionId: menuSession?.id ?? '',
                  value: formatPhoneBr(v),
                })
              }
              placeholder="(91) 98888-7777"
              keyboardType="phone-pad"
              returnKeyType="done"
            />
          </View>
        ) : null}

        <View style={styles.menuListContainer}>
          {canSelectMenuProduct(groupsState) && canSelectLiveMenuProducts(productsState) ? (
            <MenuList products={products} onSelectProduct={handleSelectProduct} />
          ) : (
            <View style={styles.menuLoading}>
              <ActivityIndicator color={color.primary.main} size="large" />
              <Text variant="body2" style={{ color: color.text.secondary, marginTop: 12 }}>
                {t('tables.loading')}
              </Text>
            </View>
          )}
        </View>

        {draft.cart.length > 0 && (
          <View style={styles.cartSection}>
            <Text variant="subtitle2" style={styles.cartTitle}>
              {t('tables.cart')} · R$ {cartTotal.toFixed(2).replace('.', ',')}
            </Text>

            <ScrollView
              style={styles.cartScroll}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              {draft.cart.map((item) => (
                <View key={item.key} style={styles.cartItem}>
                  <View style={styles.cartItemInfo}>
                    <Text variant="subtitle2" style={styles.cartItemName} numberOfLines={1}>
                      {item.productName}
                    </Text>
                    {item.complements && item.complements.length > 0 && (
                      <Text variant="caption" style={styles.cartItemComplements} numberOfLines={2}>
                        {item.complements.map((c) => c.optionName).join(', ')}
                      </Text>
                    )}
                    <Text variant="body2" style={styles.cartItemPrice}>
                      R$ {item.lineTotal.toFixed(2).replace('.', ',')}
                    </Text>
                  </View>
                  <View style={styles.qtyControl}>
                    <TouchableOpacity
                      onPress={() => changeTableCartQty(tableId, item.key, -1)}
                      style={styles.qtyBtn}
                      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                    >
                      <Text variant="h5" style={styles.qtyBtnText}>
                        −
                      </Text>
                    </TouchableOpacity>
                    <Text variant="body1" style={styles.qtyCount}>
                      {item.qty}
                    </Text>
                    <TouchableOpacity
                      onPress={() => changeTableCartQty(tableId, item.key, +1)}
                      style={styles.qtyBtn}
                      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                    >
                      <Text variant="h5" style={styles.qtyBtnText}>
                        +
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={{ marginBottom: 10, marginTop: 4 }}>
              <TextField
                label={t('tables.notes')}
                value={draft.notes}
                onChangeText={(notes) => setTableDraft(tableId, { notes })}
                placeholder={t('tables.notes')}
                multiline
                numberOfLines={2}
                returnKeyType="done"
              />
            </View>

            <Button
              label={t('tables.sendKitchen')}
              onPress={handleSendKitchen}
              loading={sendingOrder}
              disabled={
                sendingOrder ||
                Boolean(cashClosed) ||
                draft.cart.length === 0 ||
                !canSend ||
                !canSelectMenuProduct(groupsState) ||
                !canSelectLiveMenuProducts(productsState)
              }
              size="large"
            />
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  return StyleSheet.create({
    cartItem: {
      alignItems: 'center',
      backgroundColor: color.background.neutral,
      borderRadius: 8,
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 6,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    cartItemComplements: {
      color: color.text.secondary,
      fontSize: 11,
      marginTop: 1,
    },
    cartItemInfo: {
      flex: 1,
      paddingRight: 8,
    },
    cartItemName: {
      color: color.text.primary,
      fontSize: 14,
      fontWeight: '500',
    },
    cartItemPrice: {
      color: color.primary.main,
      fontSize: 13,
      fontWeight: '600',
      marginTop: 2,
    },
    cartScroll: {
      maxHeight: 160,
    },
    cartSection: {
      backgroundColor: color.background.paper,
      borderTopColor: color.grey['300'],
      borderTopWidth: 1,
      padding: 12,
    },
    cartTitle: {
      color: color.text.primary,
      fontSize: 15,
      fontWeight: '700',
      marginBottom: 8,
    },
    body: {
      flex: 1,
    },
    container: {
      backgroundColor: color.background.neutral,
      flex: 1,
    },
    menuListContainer: {
      flex: 1,
    },
    menuLoading: {
      alignItems: 'center',
      flex: 1,
      justifyContent: 'center',
      padding: 24,
    },
    qtyBtn: {
      alignItems: 'center',
      backgroundColor: color.grey['300'],
      borderRadius: 6,
      height: tokens.touch.min,
      justifyContent: 'center',
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      width: tokens.touch.min,
    },
    qtyBtnText: {
      color: color.text.secondary,
      fontSize: 18,
      fontWeight: '700',
      lineHeight: 22,
    },
    qtyControl: {
      alignItems: 'center',
      flexDirection: 'row',
    },
    qtyCount: {
      color: color.text.primary,
      fontSize: 15,
      fontWeight: '700',
      marginHorizontal: 10,
      minWidth: 20,
      textAlign: 'center',
    },
  });
}
