/**
 * Complements picker body hosted by the `/complements` formSheet route.
 * Mirrors the web drawer contract: required/min/max/allowMultiple/allowRepeat.
 */

import { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ComplementGroup, ComplementOption } from '@/api/complements';
import type { WaiterProduct } from '@/api/products';
import { Button, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { hexAlpha } from '@/lib/color-alpha';
import type { DraftComplement } from '@/state/table-draft';

// ----------------------------------------------------------------------
// Exported types
// ----------------------------------------------------------------------

export type ComplementSelection = DraftComplement;

// ----------------------------------------------------------------------
// Internal state type
// { [groupId]: { [optionId]: qty } }
// ----------------------------------------------------------------------

type GroupSelections = Record<string, Record<string, number>>;

// ----------------------------------------------------------------------

type Props = {
  product: WaiterProduct | null;
  groups: ComplementGroup[];
  onConfirm: (selections: ComplementSelection[]) => void;
  onCancel: () => void;
  hideHeader?: boolean;
};

// ----------------------------------------------------------------------

export function ComplementsSheet({ product, groups, onConfirm, onCancel, hideHeader }: Props) {
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);
  const [selections, setSelections] = useState<GroupSelections>({});

  // Reset selections whenever product changes
  useEffect(() => {
    // Reset local complement picks when the product identity changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep current selection reset
    setSelections({});
  }, [product?.id]);

  // ---- option toggle ----
  function toggleOption(group: ComplementGroup, option: ComplementOption) {
    setSelections((prev) => {
      const groupSel = { ...(prev[group.id] ?? {}) };
      const currentQty = groupSel[option.id] ?? 0;

      if (group.allowMultiple) {
        // Count total selections in this group
        const totalQty = Object.values(groupSel).reduce((acc, q) => acc + q, 0);

        if (currentQty > 0 && !group.allowRepeat) {
          // Deselect
          delete groupSel[option.id];
        } else if (currentQty > 0 && group.allowRepeat) {
          // Increment if under max
          if (totalQty < group.maxSelections) {
            groupSel[option.id] = currentQty + 1;
          }
        } else {
          // Add new selection if under max
          if (totalQty < group.maxSelections) {
            groupSel[option.id] = 1;
          }
        }
      } else {
        // Single select (radio behavior)
        if (currentQty > 0 && !group.required) {
          // Deselect allowed for optional groups
          delete groupSel[option.id];
        } else {
          // Select this option exclusively
          const next: Record<string, number> = {};
          next[option.id] = 1;
          return { ...prev, [group.id]: next };
        }
      }

      return { ...prev, [group.id]: groupSel };
    });
  }

  function decrementOption(group: ComplementGroup, optionId: string) {
    setSelections((prev) => {
      const groupSel = { ...(prev[group.id] ?? {}) };
      const qty = groupSel[optionId] ?? 0;
      if (qty <= 1) {
        delete groupSel[optionId];
      } else {
        groupSel[optionId] = qty - 1;
      }
      return { ...prev, [group.id]: groupSel };
    });
  }

  // ---- confirm ----
  function handleConfirm() {
    // Validate required groups
    for (const group of groups) {
      if (!group.required) continue;
      const groupSel = selections[group.id] ?? {};
      const totalQty = Object.values(groupSel).reduce((acc, q) => acc + q, 0);
      if (totalQty < group.minSelections) {
        Alert.alert(
          t('tables.complements'),
          `${t('tables.complementsRequired')}: ${group.name} (${t('tables.complementsMin', { min: group.minSelections })})`
        );
        return;
      }
    }

    // Build result
    const result: ComplementSelection[] = [];
    for (const group of groups) {
      const groupSel = selections[group.id] ?? {};
      for (const [optionId, qty] of Object.entries(groupSel)) {
        const option = group.options.find((o) => o.id === optionId);
        if (!option) continue;
        const optionPrice =
          group.pricingMode === 'same_price' ? group.uniformPrice : option.price;
        for (let i = 0; i < qty; i++) {
          result.push({
            groupId: group.id,
            groupName: group.name,
            optionId: option.id,
            optionName: option.name,
            price: optionPrice,
          });
        }
      }
    }

    onConfirm(result);
  }

  if (!product) {
    return null;
  }

  return (
    <SafeAreaView style={styles.container}>
      {hideHeader ? null : (
        <View style={styles.header}>
          <TouchableOpacity onPress={onCancel} style={styles.cancelBtn}>
            <Text variant="body1" style={styles.cancelBtnText}>
              {t('tables.cancel')}
            </Text>
          </TouchableOpacity>
          <Text variant="subtitle1" style={styles.headerTitle}>
            {t('tables.complements')}
          </Text>
          <View style={styles.headerSpacer} />
        </View>
      )}

      <Text variant="body2" style={styles.productName}>
        {product.name}
      </Text>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {groups.map((group) => {
          const groupSel = selections[group.id] ?? {};
          const totalInGroup = Object.values(groupSel).reduce((acc, q) => acc + q, 0);
          return (
            <View key={group.id} style={styles.group}>
              <View style={styles.groupHeader}>
                <Text variant="subtitle2" style={styles.groupName}>
                  {group.name}
                </Text>
                {group.required && (
                  <View style={styles.requiredBadge}>
                    <Text variant="caption" style={styles.requiredText}>
                      {t('tables.complementsRequired')}
                    </Text>
                  </View>
                )}
              </View>
              {group.allowMultiple && (
                <Text variant="caption" style={styles.groupHint}>
                  {group.minSelections > 0
                    ? `${t('tables.complementsMin', { min: group.minSelections })} · `
                    : ''}
                  {t('tables.complementsMax', { max: group.maxSelections })} ·{' '}
                  {t('tables.complementsSelected', { count: totalInGroup })}
                </Text>
              )}

              {group.options.filter((o) => o.active).map((option) => {
                const qty = groupSel[option.id] ?? 0;
                const isSelected = qty > 0;
                const optionPrice =
                  group.pricingMode === 'same_price' ? group.uniformPrice : option.price;

                return (
                  <TouchableOpacity
                    key={option.id}
                    onPress={() => toggleOption(group, option)}
                    style={[styles.option, isSelected && styles.optionSelected]}
                    activeOpacity={0.7}
                  >
                    <View style={styles.optionLeft}>
                      <View
                        style={[
                          styles.optionIndicator,
                          isSelected && styles.optionIndicatorSelected,
                        ]}
                      >
                        {isSelected && (
                          <Text variant="caption" style={styles.optionCheck}>
                            ✓
                          </Text>
                        )}
                      </View>
                      <View>
                        <Text variant="body1" style={styles.optionName}>
                          {option.name}
                        </Text>
                        {option.description ? (
                          <Text variant="caption" style={styles.optionDesc}>
                            {option.description}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    <View style={styles.optionRight}>
                      {optionPrice > 0 && (
                        <Text variant="body2" style={styles.optionPrice}>
                          +R$ {optionPrice.toFixed(2).replace('.', ',')}
                        </Text>
                      )}
                      {/* Qty controls for allowMultiple+allowRepeat */}
                      {group.allowMultiple && group.allowRepeat && isSelected && (
                        <View style={styles.qtyRow}>
                          <TouchableOpacity
                            onPress={() => decrementOption(group, option.id)}
                            style={styles.qtyBtn}
                          >
                            <Text variant="subtitle1" style={styles.qtyBtnText}>
                              −
                            </Text>
                          </TouchableOpacity>
                          <Text variant="body1" style={styles.qtyCount}>
                            {qty}
                          </Text>
                          <TouchableOpacity
                            onPress={() => toggleOption(group, option)}
                            style={styles.qtyBtn}
                          >
                            <Text variant="subtitle1" style={styles.qtyBtnText}>
                              +
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          );
        })}
      </ScrollView>

      {/* Confirm button */}
      <View style={styles.footer}>
        <Button label={t('tables.addToCart')} onPress={handleConfirm} size="large" />
      </View>
    </SafeAreaView>
  );
}

// ----------------------------------------------------------------------

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  return StyleSheet.create({
    cancelBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      padding: 4,
    },
    cancelBtnText: {
      color: color.text.secondary,
      fontSize: 15,
    },
    container: {
      backgroundColor: color.background.neutral,
      flex: 1,
    },
    footer: {
      backgroundColor: color.background.paper,
      borderTopColor: color.grey['300'],
      borderTopWidth: 1,
      padding: 16,
    },
    group: {
      backgroundColor: color.background.paper,
      borderRadius: 16,
      marginBottom: 16,
      overflow: 'hidden',
    },
    groupHeader: {
      alignItems: 'center',
      backgroundColor: color.background.neutral,
      flexDirection: 'row',
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    groupHint: {
      color: color.text.disabled,
      fontSize: 12,
      paddingHorizontal: 16,
      paddingVertical: 4,
    },
    groupName: {
      color: color.text.primary,
      flex: 1,
      fontSize: 15,
      fontWeight: '600',
    },
    header: {
      alignItems: 'center',
      backgroundColor: color.background.paper,
      borderBottomColor: color.grey['300'],
      borderBottomWidth: 1,
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    headerSpacer: {
      minWidth: tokens.touch.min,
      width: 60,
    },
    headerTitle: {
      color: color.text.primary,
      fontSize: 16,
      fontWeight: '700',
    },
    option: {
      alignItems: 'center',
      borderBottomColor: color.background.neutral,
      borderBottomWidth: 1,
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    optionCheck: {
      color: color.primary.contrastText,
      fontSize: 12,
      fontWeight: '700',
    },
    optionDesc: {
      color: color.text.disabled,
      fontSize: 12,
      marginTop: 2,
    },
    optionIndicator: {
      alignItems: 'center',
      borderColor: color.grey['300'],
      borderRadius: 10,
      borderWidth: 2,
      height: 20,
      justifyContent: 'center',
      marginRight: 12,
      width: 20,
    },
    optionIndicatorSelected: {
      backgroundColor: color.primary.main,
      borderColor: color.primary.main,
    },
    optionLeft: {
      alignItems: 'center',
      flex: 1,
      flexDirection: 'row',
    },
    optionName: {
      color: color.text.primary,
      fontSize: 15,
    },
    optionPrice: {
      color: color.primary.main,
      fontSize: 13,
      fontWeight: '600',
      marginBottom: 4,
    },
    optionRight: {
      alignItems: 'flex-end',
    },
    optionSelected: {
      backgroundColor: hexAlpha(color.primary.main, tokens.color.action.selectedOpacity),
    },
    productName: {
      color: color.text.secondary,
      fontSize: 14,
      paddingHorizontal: 16,
      paddingVertical: 10,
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
      fontSize: 16,
      fontWeight: '700',
    },
    qtyCount: {
      color: color.text.primary,
      fontSize: 15,
      fontWeight: '700',
      marginHorizontal: 8,
    },
    qtyRow: {
      alignItems: 'center',
      flexDirection: 'row',
    },
    requiredBadge: {
      backgroundColor: color.warning.lighter,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    requiredText: {
      color: color.warning.darker,
      fontSize: 11,
      fontWeight: '600',
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      padding: 16,
      paddingBottom: 8,
    },
  });
}
