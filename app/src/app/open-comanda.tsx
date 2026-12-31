/**
 * formSheet: open a new table comanda (name/phone).
 * Write path remains openNewTableSession. Cash-closed checks unchanged.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import type { DiningTable } from '@erp/core';

import { openNewTableSession, subscribeTables } from '@/api/tables';
import { useWaiterSession } from '@/auth/session';
import { FormSheetHeader } from '@/components/form-sheet-header';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { Button, TextField } from '@/components/ui';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useDismissFormSheet } from '@/hooks/use-dismiss-form-sheet';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { hasSheetParams } from '@/lib/form-sheet-nav';
import { formatPhoneBr, isCompletePhoneBr } from '@/lib/phone-br';
import { firstSearchParam } from '@/lib/route-params';
import { TABLE_WRITE_ERROR_KEYS } from '@/lib/table-menu';
import { mapWriteError } from '@/lib/write-error';
import { SheetStatus } from '@/components/sheet-status';

// ----------------------------------------------------------------------

export default function OpenComandaScreen() {
  return (
    <SheetAuthGate>
      <OpenComandaBody />
    </SheetAuthGate>
  );
}

function OpenComandaBody() {
  const params = useLocalSearchParams<{ tableId?: string | string[] }>();
  const tableId = firstSearchParam(params.tableId);
  const { enterpriseId, user } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const cashClosed = useCashClosed(enterpriseId);

  const [table, setTable] = useState<DiningTable | null>(null);
  const [tablesReady, setTablesReady] = useState(false);
  const [comandaName, setComandaName] = useState('');
  const [comandaPhone, setComandaPhone] = useState('');
  const [openingComanda, setOpeningComanda] = useState(false);
  const unsubTables = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enterpriseId) return undefined;
    unsubTables.current = subscribeTables(enterpriseId, (rows) => {
      setTable(rows.find((row) => row.id === tableId) ?? null);
      setTablesReady(true);
    });
    return () => {
      unsubTables.current?.();
    };
  }, [enterpriseId, tableId]);

  const close = useDismissFormSheet(tableId);

  const handleOpenComanda = useCallback(async () => {
    if (!enterpriseId || !user) return;
    if (!table) {
      Alert.alert(t('tables.notFound'));
      return;
    }
    if (cashClosed) {
      Alert.alert(t('tables.error.cashClosed'));
      return;
    }
    const name = comandaName.trim();
    if (!name) {
      Alert.alert(t('tables.error.nameRequired'));
      return;
    }
    if (!isCompletePhoneBr(comandaPhone)) {
      Alert.alert(t('tables.error.phoneRequired'));
      return;
    }
    setOpeningComanda(true);
    try {
      await openNewTableSession(enterpriseId, {
        table,
        customerName: name,
        customerPhone: comandaPhone,
        waiterUid: user.uid,
        waiterName: user.displayName ?? 'Garçom',
      });
      close();
    } catch (err) {
      Alert.alert(mapWriteError(err, t, TABLE_WRITE_ERROR_KEYS));
    } finally {
      setOpeningComanda(false);
    }
  }, [enterpriseId, table, user, cashClosed, comandaName, comandaPhone, t, close]);

  if (!hasSheetParams({ tableId })) {
    return (
      <SheetStatus
        title={t('tables.open')}
        tableId={tableId}
        message={t('sheet.missingParams')}
        onClose={close}
      />
    );
  }

  if (!tablesReady) {
    return (
      <SheetStatus
        title={t('tables.open')}
        tableId={tableId}
        loading
        onClose={close}
      />
    );
  }

  if (!table) {
    return (
      <SheetStatus
        title={t('tables.open')}
        tableId={tableId}
        message={t('tables.notFound')}
        onClose={close}
      />
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: color.background.paper }]}>
      <FormSheetHeader title={t('tables.open')} tableId={tableId} onClose={close} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.body}
      >
        <View style={{ padding: tokens.spacing.unit * 2 }}>
          <View style={{ marginBottom: tokens.spacing.unit }}>
            <TextField
              label={t('tables.customerName')}
              value={comandaName}
              onChangeText={setComandaName}
              placeholder={t('tables.customerName')}
              autoCapitalize="words"
              autoFocus
              returnKeyType="next"
            />
          </View>
          <View style={{ marginBottom: tokens.spacing.unit }}>
            <TextField
              label={t('tables.customerPhone')}
              value={comandaPhone}
              onChangeText={(v) => setComandaPhone(formatPhoneBr(v))}
              placeholder="(91) 98888-7777"
              keyboardType="phone-pad"
              returnKeyType="done"
            />
          </View>
          <View style={styles.actions}>
            <View style={{ flex: 1, marginRight: tokens.spacing.unit }}>
              <Button
                label={t('tables.cancel')}
                variant="outlined"
                color="inherit"
                onPress={close}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label={t('tables.confirm')}
                onPress={handleOpenComanda}
                loading={openingComanda}
                disabled={
                  openingComanda ||
                  Boolean(cashClosed) ||
                  !table ||
                  !comandaName.trim() ||
                  !isCompletePhoneBr(comandaPhone)
                }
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
