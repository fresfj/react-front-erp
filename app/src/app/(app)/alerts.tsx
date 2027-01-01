/**
 * app/src/app/(app)/alerts.tsx
 *
 * Alertas (Alerts) screen — Task 11 (§10.5).
 *
 * Lists tables that currently have a pendingAlert. Each row shows the alert
 * title/body from formatStaffTableAlertCopy; tap opens the table detail
 * screen; "Atendi" calls dismissTablePendingAlert to clear the badge.
 *
 * Subscribes to live tables (same subscription as Mesas tab) and hydrates
 * from read-cache for offline resilience. The subscription is updated by
 * saveReadCache inside subscribeTables, so the cache stays current.
 */

import type { DiningTable } from '@erp/core';

import { formatStaffTableAlertCopy } from '@erp/core';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dismissTablePendingAlert, subscribeTables } from '@/api/tables';
import { useWaiterSession } from '@/auth/session';
import { Button, Card, Chip, Icon, Text } from '@/components/ui';
import { useNowTick } from '@/hooks/use-now-tick';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { formatAlertWaitLabel } from '@/lib/alert-wait-label';
import { loadReadCache } from '@/lib/read-cache';
import { mapWriteError } from '@/lib/write-error';

// ----------------------------------------------------------------------

export default function AlertsScreen() {
  const { enterpriseId } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const nowMs = useNowTick();

  const [tables, setTables] = useState<DiningTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [dismissing, setDismissing] = useState<string | null>(null);

  // ---- Subscribe + offline hydration ----
  useEffect(() => {
    if (!enterpriseId) return;

    // Existing loading reset when the tenant subscription restarts.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep current hydrate/subscribe flow
    setLoading(true);

    // Hydrate from cache immediately so the list is visible before first snapshot
    loadReadCache<DiningTable[]>(enterpriseId, 'tables')
      .then((cached) => {
        if (cached && cached.length > 0) {
          setTables(cached.filter((row) => row.active));
          setLoading(false);
        }
      })
      .catch(() => {});

    // Live subscription — also updates the shared read-cache via saveReadCache
    const unsub = subscribeTables(enterpriseId, (rows) => {
      setTables(rows.filter((row) => row.active));
      setLoading(false);
    });

    return unsub;
  }, [enterpriseId]);

  // ---- Derived: only tables with a pending alert ----
  const alertTables = tables.filter((tbl) => Boolean(tbl.pendingAlert?.id));

  // ---- Atendi: dismiss the pending alert badge ----
  const handleAttend = async (tableId: string) => {
    if (!enterpriseId || dismissing) return;
    setDismissing(tableId);
    try {
      await dismissTablePendingAlert(enterpriseId, tableId);
    } catch (err: unknown) {
      Alert.alert(
        '',
        mapWriteError(err, t, {
          noNetwork: 'tables.error.noNetwork',
          generic: 'tables.error.generic',
        })
      );
    } finally {
      setDismissing(null);
    }
  };

  // ---- Navigate to table detail ----
  const handlePress = (tableId: string) => {
    router.push({ params: { tableId }, pathname: '/(app)/table/[tableId]' });
  };

  // ---- Render ----
  if (loading) {
    return (
      <View
        style={{
          alignItems: 'center',
          backgroundColor: color.background.neutral,
          flex: 1,
          justifyContent: 'center',
          padding: 24,
          paddingTop: insets.top + 24,
        }}
      >
        <ActivityIndicator size="large" color={color.primary.main} />
      </View>
    );
  }

  if (alertTables.length === 0) {
    return (
      <View
        style={{
          alignItems: 'center',
          backgroundColor: color.background.neutral,
          flex: 1,
          justifyContent: 'center',
          padding: 24,
          paddingTop: insets.top + 24,
        }}
      >
        <Icon color={color.text.disabled} name="alerts" size={48} />
        <Text variant="body1" style={{ color: color.text.secondary, marginTop: 12, textAlign: 'center' }}>
          {t('alerts.empty')}
        </Text>
      </View>
    );
  }

  return (
    <FlatList
      style={{ backgroundColor: color.background.neutral, flex: 1 }}
      contentContainerStyle={{
        padding: 16,
        paddingBottom: tokens.spacing.unit * 7 + insets.bottom,
        paddingTop: insets.top + 16,
      }}
      data={alertTables}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => {
        const alert = item.pendingAlert!;
        const copy = formatStaffTableAlertCopy({
          customerName: alert.customerName,
          tableArea: item.area,
          tableNumber: item.number,
          type: alert.type,
          waiterName: alert.waiterName,
        });
        const busy = dismissing === item.id;
        const waitLabel = formatAlertWaitLabel(alert.createdAt, nowMs, t);

        return (
          <Pressable onPress={() => handlePress(item.id)} style={{ marginBottom: 8 }}>
            <Card
              style={{
                alignItems: 'center',
                borderColor: color.error.light,
                borderWidth: 1.5,
                flexDirection: 'row',
                padding: 16,
              }}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: color.error.lighter,
                  borderRadius: tokens.radius.md,
                  height: 40,
                  justifyContent: 'center',
                  marginRight: 12,
                  width: 40,
                }}
              >
                <Icon color={color.error.main} name="alerts" size={24} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="subtitle1" numberOfLines={2} style={{ color: color.error.main }}>
                  {copy.title}
                </Text>
                <Text
                  variant="body2"
                  numberOfLines={2}
                  style={{ color: color.text.secondary, marginTop: 4 }}
                >
                  {copy.body}
                </Text>
                <View style={{ alignItems: 'center', flexDirection: 'row', marginTop: 8 }}>
                  <Chip label={t('tables.pendingAlert')} color="error" />
                  {waitLabel ? (
                    <View style={{ alignItems: 'center', flexDirection: 'row', marginLeft: 8 }}>
                      <Icon color={color.error.main} name="clock" size={16} />
                      <Text variant="caption" style={{ color: color.error.main, marginLeft: 4 }}>
                        {waitLabel}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <View style={{ justifyContent: 'center', marginLeft: 12, minWidth: tokens.spacing.unit * 12 }}>
                <Button
                  label={t('tables.attend')}
                  onPress={() => {
                    void handleAttend(item.id);
                  }}
                  disabled={Boolean(busy)}
                  loading={busy}
                  size="small"
                />
              </View>
            </Card>
          </Pressable>
        );
      }}
    />
  );
}
