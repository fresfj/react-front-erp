/**
 * Full-screen PDV barcode scanner hosted by the `/pos-scan` fullScreenModal.
 * Uses expo-camera CameraView with the scan-repeat gate from barcode-lookup.
 *
 * Camera permission is requested on first open.
 * Unknown codes: caller decides (toast / Alert). Camera stays open.
 * Same code repeats only after SCAN_REPEAT_MS of silence or leaving the lens.
 * Manual entry skips the camera repeat gate.
 *
 * Strict-Mode safety:
 *   - `shouldAcceptScan` is computed synchronously from a ref (never inside a
 *     state updater), so React Strict Mode's double-invocation of updaters
 *     cannot double-fire `onCode` or schedule duplicate timers.
 *   - `scanStateRef` is the source of truth.
 */

import type { BarcodeType } from 'expo-camera';
import type { ScanState } from '@/lib/barcode-lookup';
import type { PosScanCartRow } from '@/state/pos-scan-session';

import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Button, Icon, Text, TextField } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { SCAN_REPEAT_MS, shouldAcceptScan } from '@/lib/barcode-lookup';

// ----------------------------------------------------------------------

const BARCODE_TYPES: BarcodeType[] = [
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'code39',
  'qr',
];

const SCAN_LINE_TRAVEL = 80;

type Props = {
  rows: PosScanCartRow[];
  onClear: () => void;
  onClose: () => void;
  onCode: (code: string) => void;
  onDecrease: (key: string) => void;
  onIncrease: (key: string) => void;
};

const INITIAL_SCAN_STATE: ScanState = { lastCode: null, lastAcceptedAt: 0, present: false };

function formatMoney(value: number) {
  return `R$ ${value.toFixed(2).replace('.', ',')}`;
}

// ----------------------------------------------------------------------

export function PosScanView({
  rows,
  onClear,
  onClose,
  onCode,
  onDecrease,
  onIncrease,
}: Props) {
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const styles = useMemo(() => createStyles(color, tokens), [color, tokens]);
  const [permission, requestPermission] = useCameraPermissions();
  const [manualCode, setManualCode] = useState('');

  const scanStateRef = useRef<ScanState>(INITIAL_SCAN_STATE);
  const presenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanProgress = useSharedValue(0);

  useEffect(() => {
    scanProgress.value = withRepeat(
      withTiming(1, { duration: 2000, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, [scanProgress]);

  const scanLineStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: scanProgress.value * SCAN_LINE_TRAVEL }],
  }));

  useEffect(() => {
    return () => {
      if (presenceTimerRef.current) clearTimeout(presenceTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!permission) return;
    if (!permission.granted && !permission.canAskAgain) {
      Alert.alert(t('pos.scanPermission'));
    } else if (!permission.granted) {
      void requestPermission();
    }
  }, [permission, requestPermission, t]);

  function acceptCameraCode(data: string) {
    const nowMs = Date.now();
    const result = shouldAcceptScan(scanStateRef.current, data, nowMs);
    scanStateRef.current = result.next;
    if (!result.accept) return;

    if (presenceTimerRef.current) clearTimeout(presenceTimerRef.current);
    presenceTimerRef.current = setTimeout(() => {
      scanStateRef.current = { ...scanStateRef.current, present: false };
    }, SCAN_REPEAT_MS);

    onCode(data);
  }

  function handleManualSubmit() {
    const value = manualCode.trim();
    if (!value) return;
    onCode(value);
    setManualCode('');
  }

  function handleClear() {
    if (rows.length === 0) return;
    Alert.alert(t('pos.scanClearAll'), t('pos.scanClearConfirm'), [
      { text: t('tables.cancel'), style: 'cancel' },
      {
        text: t('pos.scanClearAll'),
        style: 'destructive',
        onPress: onClear,
      },
    ]);
  }

  const totalItems = rows.reduce((sum, row) => sum + row.qty, 0);
  const totalAmount = rows.reduce((sum, row) => sum + row.qty * row.unitPrice, 0);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text variant="h6" style={styles.title}>
            {t('pos.scanTitle')}
          </Text>
          <Text variant="body2" style={styles.hint}>
            {t('pos.scanHint')}
          </Text>
        </View>
        <Pressable
          accessibilityLabel={t('pos.scanClose')}
          accessibilityRole="button"
          onPress={onClose}
          style={styles.closeHit}
        >
          <Icon color={color.text.secondary} name="close" size={24} />
        </Pressable>
      </View>

      {permission?.granted ? (
        <View style={styles.cameraBox}>
          <CameraView
            barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
            facing="back"
            onBarcodeScanned={({ data }) => acceptCameraCode(data)}
            style={styles.camera}
          />
          <View pointerEvents="none" style={styles.overlay}>
            <View style={[styles.corner, styles.cornerTl]} />
            <View style={[styles.corner, styles.cornerTr]} />
            <View style={[styles.corner, styles.cornerBl]} />
            <View style={[styles.corner, styles.cornerBr]} />
            <Animated.View style={[styles.scanLine, scanLineStyle]} />
          </View>
        </View>
      ) : (
        <View style={styles.noPermission}>
          <Text variant="body1" style={styles.noPermissionText}>
            {t('pos.scanPermission')}
          </Text>
          {permission?.canAskAgain !== false ? (
            <View style={{ marginTop: 16 }}>
              <Button
                label={t('pos.scanPermissionGrant')}
                onPress={() => void requestPermission()}
              />
            </View>
          ) : null}
        </View>
      )}

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.body}
      >
        <View style={styles.manualRow}>
          <View style={{ flex: 1 }}>
            <TextField
              autoCapitalize="none"
              autoCorrect={false}
              label={t('pos.scanManualPlaceholder')}
              onChangeText={setManualCode}
              onSubmitEditing={handleManualSubmit}
              placeholder={t('pos.scanManualPlaceholder')}
              returnKeyType="done"
              value={manualCode}
            />
          </View>
          <Button
            disabled={!manualCode.trim()}
            label={t('pos.scanUse')}
            onPress={handleManualSubmit}
            size="small"
          />
        </View>

        <ScrollView
          contentContainerStyle={styles.cartContent}
          keyboardShouldPersistTaps="handled"
          style={styles.cart}
        >
          {rows.length === 0 ? (
            <Text variant="body2" style={styles.empty}>
              {t('pos.scanEmpty')}
            </Text>
          ) : (
            rows.map((row) => (
              <View key={row.key} style={styles.cartRow}>
                <View style={styles.cartInfo}>
                  <Text numberOfLines={1} variant="body2">
                    {row.productName}
                  </Text>
                  <Text variant="caption" style={styles.cartPrice}>
                    {formatMoney(row.unitPrice)}
                  </Text>
                </View>
                <View style={styles.qtyRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onDecrease(row.key)}
                    style={styles.qtyBtn}
                  >
                    <Icon color={color.text.secondary} name="minus" size={18} />
                  </Pressable>
                  <Text variant="subtitle2" style={styles.qtyText}>
                    {row.qty}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onIncrease(row.key)}
                    style={styles.qtyBtn}
                  >
                    <Icon color={color.text.secondary} name="plus" size={18} />
                  </Pressable>
                </View>
                <Text variant="body2" style={styles.lineTotal}>
                  {formatMoney(row.qty * row.unitPrice)}
                </Text>
              </View>
            ))
          )}
        </ScrollView>

        {rows.length > 0 ? (
          <View style={styles.totals}>
            <View style={styles.totalRow}>
              <Text variant="body2" style={styles.totalLabel}>
                {t('pos.scanTotalItems')}
              </Text>
              <Text variant="body2">{totalItems}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text variant="subtitle2">{t('pos.scanTotalAmount')}</Text>
              <Text variant="subtitle2">{formatMoney(totalAmount)}</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.footer}>
          {rows.length > 0 ? (
            <Button
              color="error"
              label={t('pos.scanClearAll')}
              onPress={handleClear}
              variant="soft"
            />
          ) : null}
          <View style={{ flex: 1 }} />
          <Button label={t('pos.scanDone')} onPress={onClose} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ----------------------------------------------------------------------

type ThemeColor = ReturnType<typeof useTheme>['color'];
type ThemeTokens = ReturnType<typeof useTheme>['tokens'];

function createStyles(color: ThemeColor, tokens: ThemeTokens) {
  return StyleSheet.create({
    body: {
      flex: 1,
    },
    camera: {
      bottom: 0,
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0,
    },
    cameraBox: {
      aspectRatio: 16 / 9,
      backgroundColor: color.common.black,
      width: '100%',
    },
    cart: {
      flex: 1,
    },
    cartContent: {
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    cartInfo: {
      flex: 1,
      minWidth: 0,
    },
    cartPrice: {
      color: color.text.secondary,
      marginTop: 2,
    },
    cartRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 8,
      minHeight: tokens.touch.min,
      paddingVertical: 8,
    },
    closeHit: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
    },
    container: {
      backgroundColor: color.background.paper,
      flex: 1,
    },
    corner: {
      borderColor: color.common.white,
      height: 24,
      position: 'absolute',
      width: 24,
    },
    cornerBl: {
      borderBottomWidth: 3,
      borderLeftWidth: 3,
      bottom: 16,
      left: 16,
    },
    cornerBr: {
      borderBottomWidth: 3,
      borderRightWidth: 3,
      bottom: 16,
      right: 16,
    },
    cornerTl: {
      borderLeftWidth: 3,
      borderTopWidth: 3,
      left: 16,
      top: 16,
    },
    cornerTr: {
      borderRightWidth: 3,
      borderTopWidth: 3,
      right: 16,
      top: 16,
    },
    empty: {
      color: color.text.secondary,
      paddingVertical: 16,
      textAlign: 'center',
    },
    footer: {
      alignItems: 'center',
      borderTopColor: color.grey['300'],
      borderTopWidth: 1,
      flexDirection: 'row',
      gap: 8,
      padding: 16,
    },
    header: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    headerText: {
      flex: 1,
      paddingRight: 8,
    },
    hint: {
      color: color.text.secondary,
      marginTop: 4,
    },
    lineTotal: {
      minWidth: 72,
      textAlign: 'right',
    },
    manualRow: {
      alignItems: 'flex-end',
      flexDirection: 'row',
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 16,
    },
    noPermission: {
      alignItems: 'center',
      backgroundColor: color.common.black,
      justifyContent: 'center',
      minHeight: 200,
      padding: 32,
    },
    noPermissionText: {
      color: color.common.white,
      textAlign: 'center',
    },
    overlay: {
      bottom: 0,
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0,
    },
    qtyBtn: {
      alignItems: 'center',
      borderColor: color.grey['300'],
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
      gap: 4,
    },
    qtyText: {
      minWidth: 24,
      textAlign: 'center',
    },
    scanLine: {
      backgroundColor: color.error.main,
      height: 2,
      left: 16,
      position: 'absolute',
      right: 16,
      top: 40,
    },
    title: {
      color: color.text.primary,
    },
    totalLabel: {
      color: color.text.secondary,
    },
    totalRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    totals: {
      borderTopColor: color.grey['300'],
      borderTopWidth: 1,
      gap: 4,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
  });
}
