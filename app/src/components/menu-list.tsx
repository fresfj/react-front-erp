/**
 * app/src/components/menu-list.tsx
 *
 * Scrollable product list with an inline search bar.
 * Renders a photo when imageUrl is present (expo-image).
 * Calls onSelectProduct when a product row is tapped.
 */

import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';

import { Text, TextField } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import type { WaiterProduct } from '@/api/products';
import { getEffectiveProductPrice } from '@/lib/product-price';
import { useI18n } from '@/i18n';

// ----------------------------------------------------------------------

type Props = {
  products: WaiterProduct[];
  onSelectProduct: (product: WaiterProduct) => void;
};

// ----------------------------------------------------------------------

export function MenuList({ products, onSelectProduct }: Props) {
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.ean ?? '').toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q)
    );
  }, [products, query]);

  return (
    <View style={styles.container}>
      {/* Search bar */}
      <View style={styles.searchRow}>
        <TextField
          label={t('tables.search')}
          value={query}
          onChangeText={setQuery}
          placeholder={t('tables.search')}
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ProductRow color={color} styles={styles} product={item} onSelect={onSelectProduct} />
        )}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text variant="body2" style={styles.emptyText}>
              {t('tables.noProducts')}
            </Text>
          </View>
        }
        contentContainerStyle={styles.list}
      />
    </View>
  );
}

// ----------------------------------------------------------------------
// Individual product row
// ----------------------------------------------------------------------

type RowStyles = ReturnType<typeof createStyles>;
type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

type RowProps = {
  product: WaiterProduct;
  onSelect: (product: WaiterProduct) => void;
  color: ThemeColor;
  styles: RowStyles;
};

function ProductRow({ product, onSelect, color, styles }: RowProps) {
  const { effectivePrice, hasDiscount, discountBadge, basePrice } = getEffectiveProductPrice(product);

  return (
    <TouchableOpacity onPress={() => onSelect(product)} style={styles.row} activeOpacity={0.7}>
      {/* Photo */}
      {product.imageUrl ? (
        <Image
          source={{ uri: product.imageUrl }}
          style={styles.photo}
          contentFit="cover"
          transition={200}
        />
      ) : (
        <View style={styles.photoPlaceholder}>
          <Text variant="h4" style={styles.photoEmoji}>
            🍽
          </Text>
        </View>
      )}

      {/* Info */}
      <View style={styles.info}>
        <Text variant="subtitle2" style={styles.name} numberOfLines={2}>
          {product.name}
        </Text>
        {product.category ? (
          <Text variant="caption" style={styles.category}>
            {product.category}
          </Text>
        ) : null}
        <View style={styles.priceRow}>
          <Text variant="subtitle2" style={styles.price}>
            R$ {effectivePrice.toFixed(2).replace('.', ',')}
          </Text>
          {hasDiscount && discountBadge ? (
            <>
              <Text variant="body2" style={styles.originalPrice}>
                R$ {basePrice.toFixed(2).replace('.', ',')}
              </Text>
              <View style={styles.discountBadge}>
                <Text variant="caption" style={styles.discountBadgeText}>
                  {discountBadge}
                </Text>
              </View>
            </>
          ) : null}
        </View>
      </View>

      {/* Add button */}
      <TouchableOpacity
        onPress={() => onSelect(product)}
        style={[styles.addBtn, { backgroundColor: color.primary.main }]}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Text variant="h4" style={[styles.addBtnText, { color: color.primary.contrastText }]}>
          +
        </Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );
}

// ----------------------------------------------------------------------

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  return StyleSheet.create({
    addBtn: {
      alignItems: 'center',
      borderRadius: 22,
      height: tokens.touch.min,
      justifyContent: 'center',
      marginLeft: 8,
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      width: tokens.touch.min,
    },
    addBtnText: {
      fontSize: 22,
      fontWeight: '300',
      lineHeight: 28,
      marginTop: -2,
    },
    category: {
      color: color.text.disabled,
      fontSize: 11,
      marginTop: 1,
    },
    container: {
      flex: 1,
    },
    discountBadge: {
      backgroundColor: color.warning.lighter,
      borderRadius: 4,
      marginLeft: 6,
      paddingHorizontal: 6,
      paddingVertical: 1,
    },
    discountBadgeText: {
      color: color.warning.darker,
      fontSize: 11,
      fontWeight: '700',
    },
    empty: {
      alignItems: 'center',
      padding: 32,
    },
    emptyText: {
      color: color.text.disabled,
      fontSize: 14,
    },
    info: {
      flex: 1,
      paddingLeft: 12,
    },
    list: {
      paddingBottom: 16,
    },
    name: {
      color: color.text.primary,
      fontSize: 15,
      fontWeight: '600',
    },
    originalPrice: {
      color: color.text.disabled,
      fontSize: 13,
      marginLeft: 6,
      textDecorationLine: 'line-through',
    },
    photo: {
      backgroundColor: color.background.neutral,
      borderRadius: 8,
      height: 64,
      width: 64,
    },
    photoEmoji: {
      fontSize: 24,
    },
    photoPlaceholder: {
      alignItems: 'center',
      backgroundColor: color.background.neutral,
      borderRadius: 8,
      height: 64,
      justifyContent: 'center',
      width: 64,
    },
    price: {
      color: color.text.primary,
      fontSize: 15,
      fontWeight: '700',
    },
    priceRow: {
      alignItems: 'center',
      flexDirection: 'row',
      marginTop: 4,
    },
    row: {
      alignItems: 'center',
      backgroundColor: color.background.paper,
      borderBottomColor: color.background.neutral,
      borderBottomWidth: 1,
      flexDirection: 'row',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    searchInput: {
      backgroundColor: color.background.neutral,
      borderRadius: 10,
      color: color.text.primary,
      flex: 1,
      fontSize: 15,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    searchRow: {
      backgroundColor: color.background.paper,
      borderBottomColor: color.grey['300'],
      borderBottomWidth: 1,
      padding: 12,
    },
  });
}
