/**
 * app/src/components/alert-banner.tsx
 *
 * In-app foreground alert banner (Task 11, §10.5).
 *
 * Rendered as an absolute overlay from (app)/_layout.tsx when a table-alert
 * notification arrives while the app is in the foreground. Triggers
 * STAFF_ALERT_VIBRATE_PATTERN on mount only when sound is enabled, and
 * auto-dismisses after 8 seconds. The banner still shows when muted.
 *
 * Tap the main area  → onPress(tableId)   – parent navigates + dismisses
 * Tap ✕              → onDismiss()        – parent dismisses
 * Timer 8 s          → onDismiss()
 */

import { useEffect } from 'react';
import { Pressable, StyleSheet, Vibration, View } from 'react-native';
import { STAFF_ALERT_VIBRATE_PATTERN } from '@erp/core';

import { Text } from '@/components/ui';
import { getSoundEnabled, loadSoundPreference } from '@/hooks/use-sound';
import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

export type BannerAlertPayload = {
  title: string;
  body: string;
  tableId: string;
};

type AlertBannerProps = {
  payload: BannerAlertPayload;
  onDismiss: () => void;
  onPress: (tableId: string) => void;
};

// ----------------------------------------------------------------------

export function AlertBanner({ payload, onDismiss, onPress }: AlertBannerProps) {
  const { body, tableId, title } = payload;
  const { color } = useTheme();

  // Vibrate once after preference load; banner always shows. Auto-dismiss 8s.
  useEffect(() => {
    let cancelled = false;
    loadSoundPreference()
      .then(() => {
        if (!cancelled && getSoundEnabled()) {
          Vibration.vibrate([...STAFF_ALERT_VIBRATE_PATTERN]);
        }
      })
      .catch(() => {});
    const timer = setTimeout(onDismiss, 8000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // vibrate + timer once on mount only; preference is read after load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View pointerEvents="box-none" style={styles.wrapper}>
      <Pressable
        style={[
          styles.container,
          { backgroundColor: color.background.paper, shadowColor: color.common.black },
        ]}
        onPress={() => onPress(tableId)}
      >
        <View style={styles.content}>
          <Text numberOfLines={1} variant="subtitle2" style={[styles.title, { color: color.text.primary }]}>
            {title}
          </Text>
          <Text numberOfLines={2} variant="body2" style={[styles.body, { color: color.text.secondary }]}>
            {body}
          </Text>
        </View>
        <Pressable hitSlop={12} style={styles.closeHit} onPress={onDismiss}>
          <Text variant="subtitle1" style={[styles.close, { color: color.text.secondary }]}>
            ✕
          </Text>
        </Pressable>
      </Pressable>
    </View>
  );
}

// ----------------------------------------------------------------------

const styles = StyleSheet.create({
  body: {
    fontSize: 13,
    marginTop: 2,
  },
  close: {
    fontSize: 16,
    fontWeight: '600',
  },
  closeHit: {
    padding: 4,
  },
  container: {
    alignItems: 'center',
    borderRadius: 16,
    elevation: 8,
    flexDirection: 'row',
    marginHorizontal: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
  },
  content: {
    flex: 1,
    paddingRight: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  wrapper: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 56,
    zIndex: 1000,
  },
});
