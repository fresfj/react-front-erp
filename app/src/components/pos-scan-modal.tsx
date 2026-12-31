/**
 * app/src/components/pos-scan-modal.tsx
 *
 * Full-screen camera modal for PDV barcode scanning.
 * Uses expo-camera CameraView with the scan-repeat gate from barcode-lookup.
 *
 * Camera permission is requested on first open.
 * Unknown codes: caller decides (toast / Alert). Camera stays open.
 * Same code repeats only after SCAN_REPEAT_MS of silence or leaving the lens.
 *
 * Strict-Mode safety:
 *   - `shouldAcceptScan` is computed synchronously from a ref (never inside a
 *     state updater), so React Strict Mode's double-invocation of updaters
 *     cannot double-fire `onScanned` or schedule duplicate timers.
 *   - `scanStateRef` is the source of truth; `setScanState` only drives a
 *     re-render when needed (currently unused in JSX, kept for debuggability).
 */

import { useEffect, useMemo, useRef } from 'react';
import { Alert, Modal, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { Button, Text } from '@/components/ui';
import { SCAN_REPEAT_MS, shouldAcceptScan } from '@/lib/barcode-lookup';
import type { ScanState } from '@/lib/barcode-lookup';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';

// ----------------------------------------------------------------------

/** Barcode types accepted on the PDV screen. */
const BARCODE_TYPES = [
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'code39',
  'qr',
] as const;

type BarcodeScanEvent = { data: string; type: string };

type Props = {
  visible: boolean;
  /** Called once per accepted scan with the raw barcode string. */
  onScanned: (code: string) => void;
  onClose: () => void;
};

// ----------------------------------------------------------------------

const INITIAL_SCAN_STATE: ScanState = { lastCode: null, lastAcceptedAt: 0, present: false };

export function PosScanModal({ visible, onScanned, onClose }: Props) {
  const { t } = useI18n();
  const { color } = useTheme();
  const styles = useMemo(() => createStyles(color), [color]);
  const [permission, requestPermission] = useCameraPermissions();

  /**
   * Ref holds the authoritative scan state so `handleBarcode` reads
   * the latest value without depending on stale closure state.
   * Never read inside a state-updater function.
   */
  const scanStateRef = useRef<ScanState>(INITIAL_SCAN_STATE);
  const presenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset scan state whenever the modal opens.
  useEffect(() => {
    if (visible) {
      scanStateRef.current = INITIAL_SCAN_STATE;
      if (presenceTimerRef.current) {
        clearTimeout(presenceTimerRef.current);
        presenceTimerRef.current = null;
      }
    }
  }, [visible]);

  // Clear any pending timer on unmount.
  useEffect(() => {
    return () => {
      if (presenceTimerRef.current) clearTimeout(presenceTimerRef.current);
    };
  }, []);

  // Request camera permission automatically on first open.
  useEffect(() => {
    if (!visible || !permission) return;
    if (!permission.granted && !permission.canAskAgain) {
      Alert.alert(t('pos.scanPermission'));
    } else if (!permission.granted) {
      void requestPermission();
    }
  }, [visible, permission, requestPermission, t]);

  /**
   * Handle a raw barcode event from CameraView.
   *
   * Pattern: compute the gate result synchronously from the ref,
   * update the ref, then run side effects — all OUTSIDE any state updater.
   * This is Strict-Mode safe because nothing here is inside a setState callback.
   */
  function handleBarcode({ data }: BarcodeScanEvent) {
    const nowMs = Date.now();
    const result = shouldAcceptScan(scanStateRef.current, data, nowMs);

    // Update the ref synchronously so the next barcode event sees fresh state.
    scanStateRef.current = result.next;

    if (!result.accept) return;

    // Schedule presence reset after SCAN_REPEAT_MS of silence.
    if (presenceTimerRef.current) clearTimeout(presenceTimerRef.current);
    presenceTimerRef.current = setTimeout(() => {
      scanStateRef.current = { ...scanStateRef.current, present: false };
    }, SCAN_REPEAT_MS);

    // Notify the parent — called exactly once per accepted scan.
    onScanned(data);
  }

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        {permission?.granted ? (
          <>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES as any }}
              onBarcodeScanned={handleBarcode}
            />
            {/* Viewfinder overlay — pointer-events none so taps pass through */}
            <View style={styles.overlay} pointerEvents="none">
              <View style={styles.viewfinder} />
            </View>
          </>
        ) : (
          <View style={styles.noPermission}>
            <Text variant="body1" style={styles.noPermissionText}>
              {t('pos.scanPermission')}
            </Text>
            {permission?.canAskAgain !== false && (
              <View style={{ marginTop: 16 }}>
                <Button
                  label={t('pos.scanPermissionGrant')}
                  onPress={() => void requestPermission()}
                />
              </View>
            )}
          </View>
        )}

        <View style={styles.closeWrap}>
          <Button label={`✕ ${t('pos.scanClose')}`} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

// ----------------------------------------------------------------------

type ThemeColor = ReturnType<typeof useTheme>['color'];

function createStyles(color: ThemeColor) {
  return StyleSheet.create({
    camera: {
      bottom: 0,
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0,
    },
    closeWrap: {
      alignSelf: 'center',
      marginBottom: 36,
    },
    container: {
      backgroundColor: color.common.black,
      flex: 1,
      justifyContent: 'flex-end',
    },
    noPermission: {
      alignItems: 'center',
      flex: 1,
      justifyContent: 'center',
      padding: 32,
    },
    noPermissionText: {
      color: color.common.white,
      fontSize: 16,
      textAlign: 'center',
    },
    overlay: {
      alignItems: 'center',
      bottom: 0,
      justifyContent: 'center',
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0,
    },
    viewfinder: {
      borderColor: 'rgba(255,255,255,0.85)',
      borderRadius: 10,
      borderWidth: 2,
      height: 200,
      width: 280,
    },
  });
}
