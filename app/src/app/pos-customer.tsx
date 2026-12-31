/**
 * formSheet: optional PDV customer name/phone. Writes stay on the POS screen.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';

import { useWaiterSession } from '@/auth/session';
import { FormSheetHeader } from '@/components/form-sheet-header';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { SheetStatus } from '@/components/sheet-status';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import {
  getPosCustomerSession,
  subscribePosCustomerSession,
} from '@/state/pos-customer-session';

// ----------------------------------------------------------------------

export default function PosCustomerScreen() {
  return (
    <SheetAuthGate>
      <PosCustomerBody />
    </SheetAuthGate>
  );
}

function PosCustomerBody() {
  const router = useRouter();
  const { canPos, loading } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const session = useSyncExternalStore(
    subscribePosCustomerSession,
    getPosCustomerSession,
    getPosCustomerSession
  );

  const seeded = useRef(Boolean(session));
  const [name, setName] = useState(session?.name ?? '');
  const [phone, setPhone] = useState(session?.phone ?? '');

  useEffect(() => {
    if (!session || seeded.current) return;
    seeded.current = true;
    setName(session.name);
    setPhone(session.phone);
  }, [session]);

  const close = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/(app)/pos');
  }, [router]);

  if (loading) {
    return <SheetStatus loading onClose={close} tableId="" title={t('pos.customerTitle')} />;
  }

  if (!canPos) {
    return <Redirect href="/(app)" />;
  }

  if (!session) {
    return (
      <SheetStatus
        message={t('sheet.missingParams')}
        onClose={close}
        tableId=""
        title={t('pos.customerTitle')}
      />
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: color.background.paper }]}>
      <FormSheetHeader title={t('pos.customerTitle')} onClose={close} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.body}
      >
        <View style={{ padding: tokens.spacing.unit * 2 }}>
          <View style={{ marginBottom: tokens.spacing.unit }}>
            <TextField
              autoCapitalize="words"
              autoFocus
              label={t('pos.customerName')}
              onChangeText={setName}
              placeholder={t('pos.customerName')}
              returnKeyType="next"
              value={name}
            />
          </View>
          <View style={{ marginBottom: tokens.spacing.unit }}>
            <TextField
              keyboardType="phone-pad"
              label={t('pos.customerPhone')}
              onChangeText={setPhone}
              placeholder={t('pos.customerPhone')}
              returnKeyType="done"
              value={phone}
            />
          </View>
          <View style={styles.actions}>
            <View style={{ flex: 1, marginRight: tokens.spacing.unit }}>
              <Button color="inherit" label={t('tables.cancel')} onPress={close} variant="outlined" />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label={t('tables.confirm')}
                onPress={() => {
                  session.onSave(name.trim(), phone.trim());
                  close();
                }}
              />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    marginTop: 8,
  },
  body: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
});
