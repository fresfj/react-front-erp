/**
 * app/src/app/(app)/pos.tsx
 *
 * PDV (Point-of-Sale) screen.
 * Guarded in-screen: redirects to /(app) if canPos is false.
 *
 * Flow: search / scan → cart (+/−) → optional customer name → payment chip → checkout.
 * Cash closed: checkout button disabled; CashBanner shows the warning.
 * Unknown barcode: Alert with the code; camera stays open.
 * Writes require network — Firebase throws on offline, caught and shown as Alert.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Redirect, useRouter } from 'expo-router';

import type { WaiterProduct } from '@/api/products';
import { listActiveProducts } from '@/api/products';
import type { CreatePosSaleInput, PosPaymentMethod } from '@/api/sales';
import { createPosSale } from '@/api/sales';
import { useTheme } from '@/hooks/use-theme';
import { useWaiterSession } from '@/auth/session';
import { CashBanner } from '@/components/cash-banner';
import { PosScanModal } from '@/components/pos-scan-modal';
import { Button, Text, TextField } from '@/components/ui';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useI18n } from '@/i18n';
import { findProductByBarcode } from '@/lib/barcode-lookup';
import { getEffectiveProductPrice } from '@/lib/product-price';
import { loadReadCache } from '@/lib/read-cache';
import { mapWriteError } from '@/lib/write-error';

// ----------------------------------------------------------------------

type CartItem = {
  product: WaiterProduct;
  qty: number;
  unitPrice: number;
  unitCost: number;
};

const PAYMENT_METHODS: {
  method: PosPaymentMethod;
  labelKey: 'pos.cash' | 'pos.pix' | 'pos.creditCard' | 'pos.debitCard';
}[] = [
  { method: 'cash', labelKey: 'pos.cash' },
  { method: 'pix', labelKey: 'pos.pix' },
  { method: 'credit_card', labelKey: 'pos.creditCard' },
  { method: 'debit_card', labelKey: 'pos.debitCard' },
];

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

// ----------------------------------------------------------------------

export default function PosScreen() {
  const router = useRouter();
  const { canPos, loading, enterpriseId, user } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();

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
  const [scanVisible, setScanVisible] = useState(false);
  const checkoutLockRef = useRef(false);

  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);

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

  // ── Early returns (after all hooks) ───────────────────────────────────
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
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

  // ── Helper functions ──────────────────────────────────────────────────
  function setItemQty(productId: string, qty: number) {
    if (qty <= 0) {
      setCart((prev) => prev.filter((i) => i.product.id !== productId));
    } else {
      setCart((prev) => prev.map((i) => (i.product.id === productId ? { ...i, qty } : i)));
    }
  }

  function handleScan(code: string) {
    const product = findProductByBarcode(products, code);
    if (!product) {
      Alert.alert(t('pos.unknownCode'), code);
      return;
    }
    addToCart(product);
  }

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
      <CashBanner />

      {/* ── Search + scan ── */}
      <View style={styles.searchRow}>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('pos.search')}
            value={query}
            onChangeText={setQuery}
            placeholder={t('pos.search')}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
        <Button label={`📷 ${t('pos.scan')}`} onPress={() => setScanVisible(true)} size="small" />
      </View>

      {/* ── Products list ── */}
      <View style={styles.productsArea}>
        {loadingProducts ? (
          <View style={styles.center}>
            <ActivityIndicator />
            <Text variant="body2" style={styles.hintText}>
              {t('pos.loading')}
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredProducts}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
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
      <View style={styles.bottomArea}>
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
                      <Text variant="subtitle1" style={styles.qtyBtnText}>
                        −
                      </Text>
                    </TouchableOpacity>
                    <Text variant="subtitle2" style={styles.qtyText}>
                      {item.qty}
                    </Text>
                    <TouchableOpacity
                      style={styles.qtyBtn}
                      onPress={() => setItemQty(item.product.id, item.qty + 1)}
                    >
                      <Text variant="subtitle1" style={styles.qtyBtnText}>
                        +
                      </Text>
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

          {/* Optional customer name */}
          <View style={{ marginTop: 8, marginBottom: 10 }}>
            <TextField
              label={t('pos.customerName')}
              value={customerName}
              onChangeText={setCustomerName}
              placeholder={t('pos.customerName')}
              returnKeyType="next"
            />
          </View>
          <View style={{ marginBottom: 10 }}>
            <TextField
              label={t('pos.customerPhone')}
              value={customerPhone}
              onChangeText={setCustomerPhone}
              placeholder={t('pos.customerPhone')}
              keyboardType="phone-pad"
              returnKeyType="done"
            />
          </View>

          {/* Payment chips */}
          <Text variant="subtitle2" style={styles.sectionLabel}>
            {t('pos.payment')}
          </Text>
          <View style={styles.paymentChips}>
            {PAYMENT_METHODS.map(({ method, labelKey }) => (
              <TouchableOpacity
                key={method}
                style={[styles.chip, payment === method && styles.chipActive]}
                onPress={() => setPayment(method)}
                accessibilityRole="radio"
                accessibilityState={{ selected: payment === method }}
              >
                <Text
                  variant="body2"
                  style={[styles.chipText, payment === method && styles.chipTextActive]}
                >
                  {t(labelKey)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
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

      {/* Scan modal */}
      <PosScanModal
        visible={scanVisible}
        onScanned={handleScan}
        onClose={() => setScanVisible(false)}
      />
    </View>
  );
}

// ----------------------------------------------------------------------

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  return StyleSheet.create({
    bottomArea: {
      backgroundColor: color.background.paper,
      borderTopColor: color.grey['300'],
      borderTopWidth: 1,
      maxHeight: '50%',
      paddingBottom: 12,
      paddingHorizontal: 12,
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
    chip: {
      alignItems: 'center',
      borderColor: color.grey['300'],
      borderRadius: 20,
      borderWidth: 1,
      justifyContent: 'center',
      marginBottom: 4,
      marginRight: 6,
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    chipActive: {
      backgroundColor: color.primary.main,
      borderColor: color.primary.main,
    },
    chipText: {
      color: color.text.secondary,
      fontSize: 13,
    },
    chipTextActive: {
      color: color.primary.contrastText,
      fontWeight: '600',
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
    paymentChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      marginBottom: 4,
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
      backgroundColor: color.background.neutral,
      borderRadius: 4,
      height: tokens.touch.min,
      justifyContent: 'center',
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      width: tokens.touch.min,
    },
    qtyBtnText: {
      color: color.text.secondary,
      fontSize: 16,
      fontWeight: '700',
      lineHeight: 20,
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
      borderRadius: 8,
      justifyContent: 'center',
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
    searchRow: {
      alignItems: 'flex-end',
      backgroundColor: color.background.paper,
      borderBottomColor: color.grey['300'],
      borderBottomWidth: 1,
      flexDirection: 'row',
      gap: 8,
      padding: 12,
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
