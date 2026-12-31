import type { LocaleKey } from '@/i18n';
import type { WaiterLoginQrScanState } from '@/lib/waiter-login-qr';

import { CameraView, useCameraPermissions } from 'expo-camera';
import { Redirect, useRouter } from 'expo-router';
import { httpsCallable } from 'firebase/functions';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Alert, Button, Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { useWaiterSession } from '@/auth/session';
import { functions } from '@/lib/firebase';
import { SCAN_REPEAT_MS } from '@/lib/barcode-lookup';
import { parseWaiterLoginQrPayload, shouldAcceptWaiterLoginQrScan } from '@/lib/waiter-login-qr';

const INITIAL_SCAN_STATE: WaiterLoginQrScanState = { lastPayload: null, present: false };

function classifyQrError(err: unknown): LocaleKey {
  const message = err instanceof Error ? err.message : String(err ?? '');
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
  if (code.includes('resource-exhausted') || message.includes('resource-exhausted')) {
    return 'login.error.tooManyRequests';
  }
  if (code.includes('permission-denied') || message.includes('permission-denied')) {
    return 'login.qrInvalid';
  }
  return 'login.qrFailed';
}

export default function LoginQrScanScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const { user, loading, blocked, signInWithQrToken } = useWaiterSession();
  const [permission, requestPermission] = useCameraPermissions();
  const [errorKey, setErrorKey] = useState<LocaleKey | null>(null);
  const busyRef = useRef(false);
  const scanStateRef = useRef<WaiterLoginQrScanState>(INITIAL_SCAN_STATE);
  const presenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!permission) return;
    if (!permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [permission, requestPermission]);

  useEffect(() => {
    if (!loading && user) {
      router.replace(blocked ? '/blocked' : '/(app)');
    }
  }, [blocked, loading, router, user]);

  useEffect(
    () => () => {
      if (presenceTimerRef.current) clearTimeout(presenceTimerRef.current);
    },
    []
  );

  const close = useCallback(() => {
    router.replace('/login');
  }, [router]);

  const bumpPresence = useCallback(() => {
    if (presenceTimerRef.current) clearTimeout(presenceTimerRef.current);
    presenceTimerRef.current = setTimeout(() => {
      scanStateRef.current = { ...scanStateRef.current, present: false };
    }, SCAN_REPEAT_MS);
  }, []);

  const onCode = useCallback(
    async (data: string) => {
      if (busyRef.current) return;
      const parsed = parseWaiterLoginQrPayload(data);
      if (!parsed) {
        setErrorKey('login.qrInvalid');
        return;
      }
      busyRef.current = true;
      setErrorKey(null);
      try {
        const exchange = httpsCallable<{ payload: string }, { customToken: string }>(
          functions,
          'exchangeWaiterLoginQr'
        );
        const result = await exchange({ payload: data.trim() });
        await signInWithQrToken(result.data.customToken);
      } catch (err) {
        setErrorKey(classifyQrError(err));
        busyRef.current = false;
      }
    },
    [signInWithQrToken]
  );

  const onBarcodeScanned = useCallback(
    (data: string) => {
      const code = data.trim();
      if (!code) return;

      bumpPresence();

      if (busyRef.current) {
        scanStateRef.current = { ...scanStateRef.current, present: true };
        return;
      }

      const result = shouldAcceptWaiterLoginQrScan(scanStateRef.current, code);
      scanStateRef.current = result.next;
      if (!result.accept) return;

      void onCode(code);
    },
    [bumpPresence, onCode]
  );

  if (!loading && user) {
    return <Redirect href={blocked ? '/blocked' : '/(app)'} />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.background.default }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: tokens.spacing.unit * 2,
          minHeight: tokens.touch.min,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text variant="h6">{t('login.qrTitle')}</Text>
          <Text variant="body2">{t('login.qrHint')}</Text>
        </View>
        <Pressable
          accessibilityLabel={t('login.qrClose')}
          accessibilityRole="button"
          onPress={close}
          style={{ minHeight: tokens.touch.min, minWidth: tokens.touch.min, justifyContent: 'center' }}
        >
          <Icon color={color.text.secondary} name="close" size={24} />
        </Pressable>
      </View>

      {permission?.granted ? (
        <CameraView
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          facing="back"
          onBarcodeScanned={({ data }) => {
            onBarcodeScanned(data);
          }}
          style={{ flex: 1 }}
        />
      ) : (
        <View style={{ padding: tokens.spacing.unit * 3, gap: tokens.spacing.unit * 2 }}>
          <Text variant="body1">
            {permission?.canAskAgain === false
              ? t('login.qrPermissionDenied')
              : t('login.qrPermission')}
          </Text>
          {permission?.canAskAgain !== false ? (
            <Button label={t('login.qrPermissionGrant')} onPress={() => void requestPermission()} />
          ) : null}
          <Button label={t('login.qrClose')} variant="outlined" onPress={close} />
        </View>
      )}

      {errorKey ? (
        <View style={{ padding: tokens.spacing.unit * 2 }}>
          <Alert severity="error">{t(errorKey)}</Alert>
        </View>
      ) : null}
    </SafeAreaView>
  );
}
