/**
 * app/src/app/(app)/_layout.tsx
 *
 * Authenticated tab shell (Task 11 additions):
 *   – §10.2  badge count: subscribes to tables, counts pendingAlert.
 *   – §11/9  Firestore alert detection: on each live snapshot (after first),
 *            detect newly appeared pendingAlert.id; show AlertBanner
 *            (Firestore-driven, works even without push permission). Deduplicates
 *            with FCM alerts by tracking seen alert IDs in a ref.
 *            Sound and vibration are owned by useTableAlertLoop.
 *   – Push registration once per session (after auth resolves).
 *   – Foreground FCM listener: marks alertId as seen, shows AlertBanner.
 *   – Kitchen ready: Firestore listener + FCM type kitchen_ready show
 *            AlertBanner unless that table is already open. No 6 s loop.
 *   – Auth-race guard: consumes pending tableId (from cold-start notification
 *            tap) once !loading && user && !blocked.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, Tabs, useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DiningTable } from '@erp/core';
import { formatStaffTableAlertCopy } from '@erp/core';

import { subscribeReadyTableOrders } from '@/api/orders';
import { subscribeTables } from '@/api/tables';
import { useWaiterSession } from '@/auth/session';
import type { BannerAlertPayload } from '@/components/alert-banner';
import { AlertBanner } from '@/components/alert-banner';
import { WaiterTabBar } from '@/components/waiter-tab-bar';
import { Icon } from '@/components/ui';
import { useTableAlertLoop } from '@/hooks/use-table-alert-loop';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import {
  collectNewKitchenReady,
  kitchenReadyAlertId,
  shouldShowKitchenReadyBanner,
} from '@/lib/kitchen-ready-alert';
import { takePendingTableId } from '@/lib/pending-nav';
import { registerPushNotifications } from '@/lib/push';
import {
  collectPendingAlertRefs,
  shouldRingTableAlerts,
  viewedTableIdFromRoute,
} from '@/lib/table-alert-loop';

// ----------------------------------------------------------------------

export default function AppLayout() {
  const { blocked, canPos, enterpriseId, loading, user } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const tabBarHeight = tokens.spacing.unit * 7 + insets.bottom;

  const [alertCount, setAlertCount] = useState(0);
  const [banner, setBanner] = useState<BannerAlertPayload | null>(null);
  const pathname = usePathname();
  const { tableId } = useGlobalSearchParams<{ tableId?: string | string[] }>();
  const [tables, setTables] = useState<DiningTable[]>([]);

  // Tracks alert IDs seen by either Firestore or FCM to prevent double-banner.
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  // Set to true after the first Firestore snapshot so login hydration is silent.
  const firstSnapshotDoneRef = useRef(false);
  const seenReadyIdsRef = useRef<Set<string>>(new Set());
  const firstReadySnapshotDoneRef = useRef(false);
  const viewedTableId = viewedTableIdFromRoute(pathname, tableId);
  const viewedTableIdRef = useRef(viewedTableId);

  useEffect(() => {
    viewedTableIdRef.current = viewedTableId;
  }, [viewedTableId]);

  // ---- §10.2 Badge + §11/9 Firestore-driven alert detection ----
  useEffect(() => {
    if (!enterpriseId) return;

    const unsub = subscribeTables(enterpriseId, (rows: DiningTable[]) => {
      setTables(rows);
      // Update badge count
      setAlertCount(rows.filter((row) => row.active && Boolean(row.pendingAlert?.id)).length);

      // First snapshot: populate seen IDs (login hydration) — no vibration
      if (!firstSnapshotDoneRef.current) {
        firstSnapshotDoneRef.current = true;
        rows.forEach((row) => {
          if (row.pendingAlert?.id) seenAlertIdsRef.current.add(row.pendingAlert.id);
        });
        return;
      }

      // Subsequent snapshots: detect newly appeared alert IDs
      rows.forEach((row) => {
        const pa = row.pendingAlert;
        if (!pa?.id || seenAlertIdsRef.current.has(pa.id)) return;

        seenAlertIdsRef.current.add(pa.id);

        // Build copy from Firestore data (not FCM payload)
        const copy = formatStaffTableAlertCopy({
          customerName: pa.customerName,
          tableArea: row.area,
          tableNumber: row.number,
          type: pa.type,
          waiterName: pa.waiterName,
        });

        setBanner({ body: copy.body, tableId: row.id, title: copy.title });
      });

      // Prune dismissed alert IDs to avoid stale memory
      const currentIds = new Set<string>(
        rows.filter((r) => r.pendingAlert?.id).map((r) => r.pendingAlert!.id)
      );
      seenAlertIdsRef.current.forEach((id) => {
        if (!currentIds.has(id)) seenAlertIdsRef.current.delete(id);
      });
    });

    return unsub;
  }, [enterpriseId]);

  const pendingAlerts = collectPendingAlertRefs(tables);
  const shouldRing = shouldRingTableAlerts(pendingAlerts, viewedTableId);
  useTableAlertLoop(shouldRing);

  useEffect(() => {
    if (!enterpriseId) return undefined;

    firstReadySnapshotDoneRef.current = false;
    seenReadyIdsRef.current = new Set();

    const unsub = subscribeReadyTableOrders(enterpriseId, (rows) => {
      if (!firstReadySnapshotDoneRef.current) {
        firstReadySnapshotDoneRef.current = true;
        rows.forEach((row) => {
          seenReadyIdsRef.current.add(kitchenReadyAlertId(row.id));
        });
        return;
      }

      const fresh = collectNewKitchenReady(seenReadyIdsRef.current, rows);
      fresh.forEach((row) => {
        seenReadyIdsRef.current.add(kitchenReadyAlertId(row.id));
      });

      const announce = fresh.find((row) =>
        shouldShowKitchenReadyBanner(row.tableId, viewedTableIdRef.current)
      );
      if (announce) {
        const title = announce.tableNumber
          ? t('tables.ready.bannerTitle', { number: announce.tableNumber })
          : t('tables.ready.bannerTitleFallback');
        const body = announce.code
          ? t('tables.ready.bannerBody', { code: announce.code })
          : t('tables.ready.bannerBodyFallback');
        setBanner({ body, tableId: announce.tableId, title });
      }

      const currentIds = new Set(rows.map((row) => kitchenReadyAlertId(row.id)));
      seenReadyIdsRef.current.forEach((id) => {
        if (!currentIds.has(id)) seenReadyIdsRef.current.delete(id);
      });
    });

    return unsub;
  }, [enterpriseId, t]);

  // ---- Push registration (once per signed-in member) ----
  const uid = user?.uid;
  useEffect(() => {
    if (!uid || !enterpriseId || blocked) return;
    registerPushNotifications(enterpriseId, uid).catch(() => {});
  }, [uid, enterpriseId, blocked]);

  // ---- Foreground FCM notification: mark alertId as seen + show banner ----
  // Deduplicates with Firestore listener via seenAlertIdsRef.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data as Record<string, unknown>;
      const tableId = String(data?.tableId ?? '');
      if (!tableId) return;

      const type = String(data?.type ?? '');
      const alertId = String(data?.alertId ?? '');
      const orderId = String(data?.orderId ?? '');

      if (type === 'kitchen_ready') {
        const readyId = alertId || (orderId ? kitchenReadyAlertId(orderId) : '');
        if (readyId && seenReadyIdsRef.current.has(readyId)) return;
        if (readyId) seenReadyIdsRef.current.add(readyId);
        if (!shouldShowKitchenReadyBanner(tableId, viewedTableIdRef.current)) return;
      } else if (alertId) {
        // Mark as seen so Firestore listener does not show a duplicate banner
        seenAlertIdsRef.current.add(alertId);
      }

      const title = String(notification.request.content.title ?? data?.title ?? '');
      const body = String(notification.request.content.body ?? data?.body ?? '');
      setBanner({ body, tableId, title });
    });
    return () => sub.remove();
  }, []);

  // ---- Auth-race guard: consume pending tableId from cold-start tap ----
  useEffect(() => {
    if (loading || !user || blocked) return;
    const tableId = takePendingTableId();
    if (tableId) {
      router.push({ params: { tableId }, pathname: '/(app)/table/[tableId]' });
    }
  }, [loading, user, blocked, router]);

  // ---- Banner callbacks (stable so AlertBanner's timer doesn't restart) ----
  const dismissBanner = useCallback(() => setBanner(null), []);
  const handleBannerPress = useCallback(
    (tid: string) => {
      setBanner(null);
      router.push({ params: { tableId: tid }, pathname: '/(app)/table/[tableId]' });
    },
    [router]
  );

  // ---- Guards ----
  if (loading) {
    return (
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.center, { backgroundColor: color.background.neutral }]}
      >
        <ActivityIndicator size="large" color={color.primary.main} />
      </SafeAreaView>
    );
  }

  if (!user) {
    return <Redirect href="/login" />;
  }

  if (blocked) {
    return <Redirect href="/blocked" />;
  }

  return (
    <View style={[styles.root, { backgroundColor: color.background.neutral }]}>
        <Tabs
          tabBar={(props) => <WaiterTabBar {...props} />}
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: tokens.color.primary.main,
            tabBarInactiveTintColor: color.text.secondary,
            tabBarStyle: {
              backgroundColor: 'transparent',
              height: tabBarHeight,
              paddingBottom: insets.bottom,
              paddingTop: tokens.spacing.unit,
            },
            tabBarItemStyle: { minHeight: tokens.touch.min },
          }}
        >
        <Tabs.Screen
          name="index"
          options={{
            tabBarLabel: t('tabs.tables'),
            title: t('tabs.tables'),
            tabBarIcon: ({ color: tint, size }) => (
              <Icon name="tables" color={String(tint)} size={size} />
            ),
          }}
        />
        <Tabs.Screen
          name="alerts"
          options={{
            tabBarBadge: alertCount > 0 ? alertCount : undefined,
            tabBarLabel: t('tabs.alerts'),
            title: t('tabs.alerts'),
            tabBarIcon: ({ color: tint, size }) => (
              <Icon name="alerts" color={String(tint)} size={size} />
            ),
          }}
        />
        <Tabs.Screen
          name="pos"
          options={{
            href: canPos ? undefined : null,
            tabBarLabel: t('tabs.pos'),
            title: t('tabs.pos'),
            tabBarIcon: ({ color: tint, size }) => (
              <Icon name="pos" color={String(tint)} size={size} />
            ),
          }}
        />
        <Tabs.Screen
          name="account"
          options={{
            tabBarLabel: t('tabs.account'),
            title: t('tabs.account'),
            tabBarIcon: ({ color: tint, size }) => (
              <Icon name="account" color={String(tint)} size={size} />
            ),
          }}
        />
        {/* Nested table screen — hidden from tab bar */}
        <Tabs.Screen
          name="table/[tableId]"
          options={{
            headerShown: false,
            href: null,
          }}
        />
        {/* Success after kitchen order or POS sale — hidden from tab bar */}
        <Tabs.Screen
          name="success"
          options={{
            animation: 'fade',
            headerShown: false,
            href: null,
            tabBarStyle: { display: 'none' },
          }}
        />
      </Tabs>

        {banner ? (
          <AlertBanner
            payload={banner}
            onDismiss={dismissBanner}
            onPress={handleBannerPress}
          />
        ) : null}
      </View>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  root: {
    flex: 1,
  },
});
