/**
 * app/src/app/_layout.tsx
 *
 * Root layout (Task 11 additions):
 *   – setNotificationHandler: suppresses system alert in foreground
 *     (we show our own AlertBanner in (app)/_layout.tsx instead).
 *   – addNotificationResponseReceivedListener: immediate navigation for
 *     background taps (session is already resolved when app is backgrounded).
 *   – getLastNotificationResponseAsync: cold-start tap. Session context is
 *     not accessible here, so we store the tableId in setPendingTableId and
 *     (app)/_layout.tsx navigates once !loading && user && !blocked.
 */

import { useEffect, useState } from 'react';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { Platform } from 'react-native';
import {
  Barlow_700Bold,
  Barlow_800ExtraBold,
  useFonts as useBarlow,
} from '@expo-google-fonts/barlow';
import {
  PublicSans_400Regular,
  PublicSans_500Medium,
  PublicSans_600SemiBold,
  PublicSans_700Bold,
  useFonts as usePublicSans,
} from '@expo-google-fonts/public-sans';
import { tokens } from '@erp/design-tokens';

import { SessionProvider } from '@/auth/session';
import { ErrorBoundary } from '@/components/error-boundary';
import { SplashGate } from '@/components/splash-gate';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { loadThemePreference } from '@/hooks/use-theme-preference';
import { I18nProvider } from '@/i18n';
import { setPendingTableId } from '@/lib/pending-nav';

const FORM_SHEET_OPTIONS = {
  animation: 'default' as const,
  presentation: 'formSheet' as const,
  sheetGrabberVisible: true,
  sheetCornerRadius: 16,
  sheetLargestUndimmedDetentIndex: 'none' as const,
};

SplashScreen.preventAutoHideAsync();

// Suppress system notification while app is in foreground; we show our own
// AlertBanner + vibration via addNotificationReceivedListener instead.
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowAlert: false,
      shouldShowBanner: false,
      shouldShowList: false,
    }),
  });
}

// ----------------------------------------------------------------------

const LIGHT_THEME = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: tokens.color.background.light.default,
    primary: tokens.color.primary.main,
  },
};

const DARK_THEME = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: tokens.color.background.dark.default,
    primary: tokens.color.primary.main,
  },
};

// ----------------------------------------------------------------------

function extractTableId(data: Record<string, unknown>): string {
  return String(data?.tableId ?? '');
}

// ----------------------------------------------------------------------

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const router = useRouter();

  const [publicSansLoaded, publicSansError] = usePublicSans({
    PublicSans_400Regular,
    PublicSans_500Medium,
    PublicSans_600SemiBold,
    PublicSans_700Bold,
  });

  const [barlowLoaded, barlowError] = useBarlow({
    Barlow_700Bold,
    Barlow_800ExtraBold,
  });

  const fontsLoaded = publicSansLoaded && barlowLoaded;
  const fontError = publicSansError ?? barlowError;
  const fontsReady = Boolean(fontsLoaded || fontError);

  // Once component mounts expo-router's navigation tree is ready.
  const [navReady, setNavReady] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount flag for expo-router tree
    setNavReady(true);
  }, []);

  useEffect(() => {
    loadThemePreference().catch(() => {});
  }, []);

  // Cold-start: app was completely killed and opened by tapping a notification.
  // Session context is not available here, so store the tableId; (app)/_layout.tsx
  // will navigate once auth resolves (!loading && user && !blocked).
  useEffect(() => {
    if (!navReady || Platform.OS === 'web') return;
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!response) return;
        const data = response.notification.request.content.data as Record<string, unknown>;
        const tableId = extractTableId(data);
        if (tableId) setPendingTableId(tableId);
      })
      .catch(() => {});
  }, [navReady]);

  // Background tap: app was running in background, session is already resolved.
  // Navigate directly — no need to defer to auth guard.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as Record<string, unknown>;
      const tableId = extractTableId(data);
      if (tableId) {
        router.push({ params: { tableId }, pathname: '/(app)/table/[tableId]' });
      }
    });
    return () => sub.remove();
  }, [router]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DARK_THEME : LIGHT_THEME}>
      <I18nProvider>
        <SessionProvider>
          <ErrorBoundary>
            <SplashGate fontsReady={fontsReady} />
            <Stack screenOptions={{ animation: 'fade', headerShown: false }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="login" />
              <Stack.Screen name="forgot-password" />
              <Stack.Screen name="blocked" />
              <Stack.Screen name="(app)" />
              <Stack.Screen name="error" options={{ animation: 'fade' }} />
              <Stack.Screen
                name="open-comanda"
                options={{
                  ...FORM_SHEET_OPTIONS,
                  sheetAllowedDetents: [0.5, 1],
                  sheetInitialDetentIndex: 0,
                }}
              />
              <Stack.Screen
                name="pre-bill"
                options={{
                  ...FORM_SHEET_OPTIONS,
                  sheetAllowedDetents: [0.5, 1],
                  sheetInitialDetentIndex: 1,
                }}
              />
              <Stack.Screen
                name="complements"
                options={{
                  ...FORM_SHEET_OPTIONS,
                  // SDK 58 fitToContents rejects flex:1; complements body is a bounded list.
                  sheetAllowedDetents: [0.5, 1],
                  sheetInitialDetentIndex: 1,
                }}
              />
              <Stack.Screen
                name="table-menu"
                options={{
                  ...FORM_SHEET_OPTIONS,
                  sheetAllowedDetents: [1],
                  sheetInitialDetentIndex: 0,
                }}
              />
              <Stack.Screen
                name="pos-scan"
                options={{
                  animation: 'default',
                  presentation: 'fullScreenModal',
                }}
              />
              <Stack.Screen
                name="login-qr-scan"
                options={{
                  animation: 'default',
                  presentation: 'fullScreenModal',
                }}
              />
              <Stack.Screen
                name="pos-customer"
                options={{
                  ...FORM_SHEET_OPTIONS,
                  sheetAllowedDetents: [0.5, 1],
                  sheetInitialDetentIndex: 0,
                }}
              />
              <Stack.Screen
                name="account-select"
                options={{
                  ...FORM_SHEET_OPTIONS,
                  sheetAllowedDetents: [0.5, 1],
                  sheetInitialDetentIndex: 0,
                }}
              />
              <Stack.Screen
                name="payment-select"
                options={{
                  ...FORM_SHEET_OPTIONS,
                  sheetAllowedDetents: [0.5, 1],
                  sheetInitialDetentIndex: 0,
                }}
              />
            </Stack>
          </ErrorBoundary>
        </SessionProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
