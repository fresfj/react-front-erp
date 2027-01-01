/**
 * app/src/app/(app)/pos.tsx
 *
 * PDV (Point-of-Sale) screen.
 * Guarded in-screen: redirects to /(app) if canPos is false.
 *
 * Flow: search / scan → cart (+/−) → optional customer name → payment select → checkout.
 * Cash closed: checkout button disabled; CashBanner shows the warning.
 * Unknown barcode: Alert with the code; camera stays open.
 * Writes require network — Firebase throws on offline, caught and shown as Alert.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { WaiterProduct } from '@/api/products';
import { listActiveProducts } from '@/api/products';
import type { CreatePosSaleInput, PosPaymentMethod } from '@/api/sales';
import { createPosSale } from '@/api/sales';
import { useTheme } from '@/hooks/use-theme';
import { useWaiterSession } from '@/auth/session';
import { CashBanner } from '@/components/cash-banner';
import { ChromeOverlay, listPaddingTop } from '@/components/chrome-overlay';
import { Button, Icon, Text, TextField } from '@/components/ui';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useHideOnScroll } from '@/hooks/use-hide-on-scroll';
import { useI18n } from '@/i18n';
import { hexAlpha } from '@/lib/color-alpha';
import { findProductByBarcode } from '@/lib/barcode-lookup';
import { getEffectiveProductPrice } from '@/lib/product-price';
import { loadReadCache } from '@/lib/read-cache';
import { mapWriteError } from '@/lib/write-error';
import { bindPaymentSelectSession, unbindPaymentSelectSession } from '@/state/payment-select-session';
import { bindPosCustomerSession, unbindPosCustomerSession } from '@/state/pos-customer-session';
import { bindPosScanSession, unbindPosScanSession } from '@/state/pos-scan-session';

// ----------------------------------------------------------------------

type CartItem = {
  product: WaiterProduct;
  qty: number;
  unitPrice: number;
  unitCost: number;
};

function paymentLabelKey(
  method: PosPaymentMethod
): 'pos.cash' | 'pos.pix' | 'pos.creditCard' | 'pos.debitCard' {
  if (method === 'pix') return 'pos.pix';
  if (method === 'credit_card') return 'pos.creditCard';
  if (method === 'debit_card') return 'pos.debitCard';
  return 'pos.cash';
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

// ----------------------------------------------------------------------

export default function PosScreen() {
  const router = useRouter();
  const { canPos, loading, enterpriseId, user } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens, recipes } = useTheme();

  // ── All useState declarations ─────────────────────────────────────────
  const [products, setProducts] = useState<WaiterProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [query, setQuery] = useState('');
  const [payment, setPayment] = useState<PosPaymentMethod | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const cashClosed = useCashClosed(enterpriseId);
  const [checkingOut, setCheckingOut] = useState(false);
  const checkoutLockRef = useRef(false);

  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [overlayHeight, setOverlayHeight] = useState(tokens.spacing.unit * 10);
  const { forceVisible, onScrollY, visible } = useHideOnScroll('top', keyboardOpen);
  const tabPad = tokens.spacing.unit * 7 + insets.bottom;

  const styles = useMemo(() => createStyles(color, tokens, recipes), [color, tokens, recipes]);

  // ── All useEffect declarations ────────────────────────────────────────
  useEffect(() => {
    if (!enterpriseId) return;
    // Existing loading reset when product fetch restarts.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep current product load flow
    setLoadingProducts(true);
    const load = async () => {
      try {
        const prods = await listActiveProducts(enterpriseId);
        setProducts(prods);
      } catch {
        const cached = await loadReadCache<WaiterProduct[]>(enterpriseId, 'products');
        setProducts(cached ?? []);
      } finally {
        setLoadingProducts(false);
      }
    };
    void load();
  }, [enterpriseId]);

  // ── All useMemo / useCallback — MUST be before any early returns ──────
  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.ean ?? '').toLowerCase().includes(q)
    );
  }, [products, query]);

  const addToCart = useCallback((product: WaiterProduct) => {
    const { effectivePrice } = getEffectiveProductPrice(product);
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        return prev.map((i, j) => (j === idx ? { ...i, qty: i.qty + 1 } : i));
      }
      return [
        ...prev,
        {
          product,
          qty: 1,
          unitPrice: effectivePrice,
          unitCost: product.costPrice ?? 0,
        },
      ];
    });
  }, []);

  const setItemQty = useCallback((productId: string, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((i) => i.product.id !== productId));
    } else {
      setCart((prev) => prev.map((i) => (i.product.id === productId ? { ...i, qty } : i)));
    }
  }, []);

  const handleScan = useCallback(
    (code: string) => {
      const product = findProductByBarcode(products, code);
      if (!product) {
        Alert.alert(t('pos.unknownCode'), code);
        return;
      }
      addToCart(product);
    },
    [addToCart, products, t]
  );

  useEffect(() => {
    bindPosScanSession({
      onClear: () => setCart([]),
      onCode: handleScan,
      onDecrease: (key) => {
        setCart((prev) => {
          const row = prev.find((item) => item.product.id === key);
          if (!row) return prev;
          if (row.qty <= 1) return prev.filter((item) => item.product.id !== key);
          return prev.map((item) =>
            item.product.id === key ? { ...item, qty: item.qty - 1 } : item
          );
        });
      },
      onIncrease: (key) => {
        setCart((prev) =>
          prev.map((item) => (item.product.id === key ? { ...item, qty: item.qty + 1 } : item))
        );
      },
      rows: cart.map((item) => ({
        key: item.product.id,
        productName: item.product.name,
        qty: item.qty,
        unitPrice: item.unitPrice,
      })),
    });
  }, [cart, handleScan]);

  useEffect(() => () => unbindPosScanSession(), []);

  useEffect(() => {
    bindPosCustomerSession({
      name: customerName,
      onSave: (name, phone) => {
        setCustomerName(name);
        setCustomerPhone(phone);
      },
      phone: customerPhone,
    });
  }, [customerName, customerPhone]);

  useEffect(() => () => unbindPosCustomerSession(), []);

  useEffect(() => () => unbindPaymentSelectSession(), []);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    if (!loadingProducts) return;
    forceVisible();
  }, [forceVisible, loadingProducts]);

  // ── Early returns (after all hooks) ───────────────────────────────────
  if (loading) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <ActivityIndicator color={color.primary.main} size="large" />
      </View>
    );
  }

  if (!canPos) {
    return <Redirect href="/(app)" />;
  }

  // ── Derived values (not hooks) ────────────────────────────────────────
  const subtotal = cart.reduce((acc, i) => acc + i.qty * i.unitPrice, 0);
  const totalCost = cart.reduce((acc, i) => acc + i.qty * i.unitCost, 0);
  const canCheckout =
    cart.length > 0 && payment !== null && cashClosed === false && !checkingOut;

  async function handleCheckout() {
    if (checkoutLockRef.current) return;
    if (!enterpriseId) return;
    if (cart.length === 0) {
      Alert.alert(t('pos.error.cartEmpty'));
      return;
    }
    if (!payment) {
      Alert.alert(t('pos.error.noPayment'));
      return;
    }
    if (cashClosed !== false) {
      Alert.alert(t('pos.error.cashClosed'));
      return;
    }

    checkoutLockRef.current = true;
    setCheckingOut(true);

    try {
      const sub = roundMoney(subtotal);
      const input: CreatePosSaleInput = {
        sellerUid: user?.uid,
        sellerEmail: user?.email ?? undefined,
        items: cart.map((i) => ({
          productId: i.product.id,
          productName: i.product.name,
          productSku: i.product.sku,
          unit: i.product.unit,
          qty: i.qty,
          unitPrice: i.unitPrice,
          unitCost: i.unitCost,
        })),
        subtotal: sub,
        total: sub,
        totalCost: roundMoney(totalCost),
        grossProfit: roundMoney(subtotal - totalCost),
        payments: [{ method: payment, amount: sub }],
        paidAmount: sub,
        changeAmount: 0,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
      };

      await createPosSale(enterpriseId, input);

      setCart([]);
      setPayment(null);
      setCustomerName('');
      setCustomerPhone('');
      router.replace({ params: { kind: 'pos-sale' }, pathname: '/(app)/success' });
    } catch (err) {
      Alert.alert(
        mapWriteError(err, t, {
          noNetwork: 'pos.error.noNetwork',
          generic: 'pos.error.generic',
          cashClosed: 'pos.error.cashClosed',
          noStock: 'pos.error.noStock',
        })
      );
    } finally {
      setCheckingOut(false);
      checkoutLockRef.current = false;
    }
  }

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <ChromeOverlay onHeight={setOverlayHeight} visible={visible}>
        <CashBanner />
        <View style={styles.searchRow}>
          <View style={{ flex: 1 }}>
            <TextField
              value={query}
              onChangeText={setQuery}
              placeholder={t('pos.search')}
              autoCapitalize="none"
              returnKeyType="search"
              clearButtonMode="while-editing"
              accessibilityLabel={t('pos.search')}
            />
          </View>
          <Pressable
            accessibilityLabel={t('pos.scan')}
            accessibilityRole="button"
            onPress={() => router.push('/pos-scan')}
            style={styles.scanBtn}
          >
            <Icon color={color.primary.contrastText} name="barcode" size={20} />
            <Text variant="body2" style={styles.scanBtnText}>
              {t('pos.scan')}
            </Text>
          </Pressable>
        </View>
      </ChromeOverlay>

      {/* ── Products list ── */}
      <View style={styles.productsArea}>
        {loadingProducts ? (
          <View style={[styles.center, { paddingTop: overlayHeight }]}>
            <ActivityIndicator color={color.primary.main} />
            <Text variant="body2" style={styles.hintText}>
              {t('pos.loading')}
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredProducts}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            onScroll={(event) => {
              onScrollY(event.nativeEvent.contentOffset.y);
            }}
            scrollEventThrottle={16}
            contentContainerStyle={{
              paddingBottom: tabPad,
              paddingTop: listPaddingTop(visible, overlayHeight, insets.top),
            }}
            renderItem={({ item }) => {
              const { effectivePrice } = getEffectiveProductPrice(item);
              return (
                <TouchableOpacity
                  style={styles.productRow}
                  onPress={() => addToCart(item)}
                  accessibilityRole="button"
                >
                  <View style={styles.productInfo}>
                    <Text variant="subtitle2" style={styles.productName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text variant="caption" style={styles.productSku}>
                      {item.sku}
                    </Text>
                  </View>
                  <Text variant="subtitle2" style={styles.productPrice}>
                    R$ {effectivePrice.toFixed(2).replace('.', ',')}
                  </Text>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text variant="body2" style={styles.emptyText}>
                {t('tables.noProducts')}
              </Text>
            }
            ItemSeparatorComponent={() => <View style={styles.separator} />}
          />
        )}
      </View>

      {/* ── Bottom: cart + payment + checkout ── */}
      <View style={[styles.bottomArea, { marginBottom: tabPad }]}>
        {/* Scrollable content: cart, customer, payment */}
        <ScrollView
          style={styles.bottomScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Cart items */}
          {cart.length === 0 ? (
            <Text variant="body2" style={styles.cartEmptyText}>
              {t('pos.cartEmpty')}
            </Text>
          ) : (
            <>
              <Text variant="subtitle2" style={styles.sectionLabel}>
                {t('pos.cart')}
              </Text>
              {cart.map((item) => (
                <View key={item.product.id} style={styles.cartRow}>
                  <Text variant="body2" style={styles.cartName} numberOfLines={1}>
                    {item.product.name}
                  </Text>
                  <View style={styles.qtyRow}>
                    <TouchableOpacity
                      style={styles.qtyBtn}
                      onPress={() => setItemQty(item.product.id, item.qty - 1)}
                    >
                      <Icon color={color.text.primary} name="minus" size={18} />
                    </TouchableOpacity>
                    <Text variant="subtitle2" style={styles.qtyText}>
                      {item.qty}
                    </Text>
                    <TouchableOpacity
                      style={styles.qtyBtn}
                      onPress={() => setItemQty(item.product.id, item.qty + 1)}
                    >
                      <Icon color={color.text.primary} name="plus" size={18} />
                    </TouchableOpacity>
                  </View>
                  <Text variant="body2" style={styles.cartLineTotal}>
                    R$ {roundMoney(item.qty * item.unitPrice).toFixed(2).replace('.', ',')}
                  </Text>
                </View>
              ))}
              <View style={styles.totalsRow}>
                <Text variant="subtitle2" style={styles.totalsLabel}>
                  {t('pos.total')}
                </Text>
                <Text variant="subtitle1" style={styles.totalsValue}>
                  R$ {roundMoney(subtotal).toFixed(2).replace('.', ',')}
                </Text>
              </View>
            </>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              bindPosCustomerSession({
                name: customerName,
                onSave: (name, phone) => {
                  setCustomerName(name);
                  setCustomerPhone(phone);
                },
                phone: customerPhone,
              });
              router.push('/pos-customer');
            }}
            style={styles.customerBtn}
          >
            <Icon color={color.text.secondary} name="account" size={20} />
            <View style={{ flex: 1 }}>
              <Text variant="subtitle2" style={{ color: color.text.primary }}>
                {customerName.trim() || t('pos.customerCta')}
              </Text>
              <Text variant="caption" style={{ color: color.text.secondary, marginTop: 2 }}>
                {customerPhone.trim() || t('pos.customerOptional')}
              </Text>
            </View>
            <Icon color={color.text.secondary} name="chevron-right" size={20} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              bindPaymentSelectSession({
                onSelect: setPayment,
                selected: payment,
              });
              router.push('/payment-select');
            }}
            style={styles.customerBtn}
          >
            <Icon color={color.text.secondary} name="payment" size={20} />
            <View style={{ flex: 1 }}>
              <Text variant="subtitle2" style={{ color: color.text.primary }}>
                {t('pos.payment')}
              </Text>
              <Text variant="caption" style={{ color: color.text.secondary, marginTop: 2 }}>
                {payment ? t(paymentLabelKey(payment)) : t('pos.selectPayment')}
              </Text>
            </View>
            <Icon color={color.text.secondary} name="chevron-right" size={20} />
          </Pressable>
        </ScrollView>

        {/* Checkout button — always visible outside the ScrollView */}
        <View style={{ marginTop: 10 }}>
          <Button
            label={t('pos.checkout')}
            onPress={() => void handleCheckout()}
            disabled={!canCheckout}
            loading={checkingOut}
            size="large"
          />
        </View>
      </View>

    </View>
  );
}

// ----------------------------------------------------------------------

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];
type ThemeRecipes = ReturnType<typeof useTheme>['recipes'];

function createStyles(color: ThemeColor, tokens: ThemeTokens, recipes: ThemeRecipes) {
  return StyleSheet.create({
    bottomArea: {
      backgroundColor: color.background.paper,
      borderTopColor: color.grey['300'],
      borderTopWidth: 1,
      maxHeight: '50%',
      paddingBottom: 16,
      paddingHorizontal: 16,
      paddingTop: 0,
    },
    bottomScroll: {
      flexShrink: 1,
      paddingTop: 12,
    },
    cartEmptyText: {
      color: color.text.disabled,
      fontSize: 13,
      marginBottom: 4,
      textAlign: 'center',
    },
    cartLineTotal: {
      color: color.text.primary,
      fontSize: 13,
      fontWeight: '600',
      minWidth: 72,
      textAlign: 'right',
    },
    cartName: {
      color: color.text.primary,
      flex: 1,
      fontSize: 13,
    },
    cartRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 8,
      marginBottom: 4,
    },
    center: {
      alignItems: 'center',
      flex: 1,
      justifyContent: 'center',
      padding: 16,
    },
    checkoutBtn: {
      alignItems: 'center',
      backgroundColor: color.primary.main,
      borderRadius: 8,
      marginTop: 10,
      paddingVertical: 14,
    },
    checkoutBtnDisabled: {
      backgroundColor: color.primary.light,
    },
    checkoutBtnText: {
      color: color.primary.contrastText,
      fontSize: 16,
      fontWeight: '700',
    },
    container: {
      backgroundColor: color.background.neutral,
      flex: 1,
    },
    customerInput: {
      backgroundColor: color.background.neutral,
      borderColor: color.grey['300'],
      borderRadius: 8,
      borderWidth: 1,
      color: color.text.primary,
      fontSize: 14,
      marginBottom: 10,
      marginTop: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    emptyText: {
      color: color.text.disabled,
      marginTop: 24,
      textAlign: 'center',
    },
    hintText: {
      color: color.text.disabled,
      fontSize: 13,
      marginTop: 8,
    },
    productInfo: {
      flex: 1,
    },
    productName: {
      color: color.text.primary,
      fontSize: 14,
      fontWeight: '600',
    },
    productPrice: {
      color: color.primary.main,
      fontSize: 14,
      fontWeight: '700',
      marginLeft: 8,
    },
    productRow: {
      alignItems: 'center',
      backgroundColor: color.background.paper,
      flexDirection: 'row',
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    productSku: {
      color: color.text.secondary,
      fontSize: 11,
    },
    productsArea: {
      flex: 1,
    },
    qtyBtn: {
      alignItems: 'center',
      backgroundColor: color.background.paper,
      borderColor: hexAlpha(color.grey['500'], recipes.input.borderAlpha),
      borderRadius: tokens.radius.md,
      borderWidth: 1,
      height: tokens.touch.min,
      justifyContent: 'center',
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      width: tokens.touch.min,
    },
    qtyRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 6,
    },
    qtyText: {
      color: color.text.primary,
      fontSize: 14,
      fontWeight: '600',
      minWidth: 20,
      textAlign: 'center',
    },
    scanBtn: {
      alignItems: 'center',
      backgroundColor: color.primary.main,
      borderRadius: tokens.radius.md,
      flexDirection: 'row',
      gap: 8,
      justifyContent: 'center',
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    scanBtnText: {
      color: color.primary.contrastText,
      fontSize: 13,
      fontWeight: '600',
    },
    searchInput: {
      backgroundColor: color.background.paper,
      borderColor: color.grey['300'],
      borderRadius: 8,
      borderWidth: 1,
      color: color.text.primary,
      flex: 1,
      fontSize: 14,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    customerBtn: {
      alignItems: 'center',
      backgroundColor: color.background.neutral,
      borderRadius: tokens.radius.md,
      flexDirection: 'row',
      gap: 8,
      marginBottom: 8,
      marginTop: 8,
      minHeight: tokens.touch.min,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    searchRow: {
      alignItems: 'center',
      backgroundColor: 'transparent',
      flexDirection: 'row',
      gap: 8,
      padding: 16,
    },
    sectionLabel: {
      color: color.text.secondary,
      fontSize: 13,
      fontWeight: '600',
      marginBottom: 6,
    },
    separator: {
      backgroundColor: color.background.neutral,
      height: 1,
      marginHorizontal: 16,
    },
    totalsLabel: {
      color: color.text.secondary,
      fontSize: 14,
      fontWeight: '600',
    },
    totalsRow: {
      borderTopColor: color.grey['300'],
      borderTopWidth: 1,
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 6,
      paddingTop: 8,
    },
    totalsValue: {
      color: color.text.primary,
      fontSize: 16,
      fontWeight: '700',
    },
  });
}
