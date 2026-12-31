/**
 * formSheet: pick cash / PIX / credit / debit. Caller binds the session.
 */

import { useCallback, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { FormSheetHeader } from '@/components/form-sheet-header';
import { SelectOptionRow } from '@/components/select-option-row';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { SheetStatus } from '@/components/sheet-status';
import { useTheme } from '@/hooks/use-theme';
import type { LocaleKey } from '@/i18n';
import { useI18n } from '@/i18n';
import type { PaymentSelectMethod } from '@/state/payment-select-session';
import {
  getPaymentSelectSession,
  subscribePaymentSelectSession,
} from '@/state/payment-select-session';

// ----------------------------------------------------------------------

const METHODS: { method: PaymentSelectMethod; labelKey: LocaleKey }[] = [
  { method: 'cash', labelKey: 'pos.cash' },
  { method: 'pix', labelKey: 'pos.pix' },
  { method: 'credit_card', labelKey: 'pos.creditCard' },
  { method: 'debit_card', labelKey: 'pos.debitCard' },
];

export default function PaymentSelectScreen() {
  return (
    <SheetAuthGate>
      <PaymentSelectBody />
    </SheetAuthGate>
  );
}

function PaymentSelectBody() {
  const router = useRouter();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const session = useSyncExternalStore(
    subscribePaymentSelectSession,
    getPaymentSelectSession,
    getPaymentSelectSession
  );

  const close = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/(app)');
  }, [router]);

  if (!session) {
    return (
      <SheetStatus
        message={t('sheet.missingParams')}
        onClose={close}
        tableId=""
        title={t('pos.payment')}
      />
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: color.background.paper }]}>
      <FormSheetHeader title={t('pos.payment')} onClose={close} />
      <ScrollView contentContainerStyle={{ padding: tokens.spacing.unit * 2 }}>
        {METHODS.map(({ method, labelKey }) => (
          <SelectOptionRow
            key={method}
            label={t(labelKey)}
            onPress={() => {
              session.onSelect(method);
              close();
            }}
            selected={session.selected === method}
          />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
