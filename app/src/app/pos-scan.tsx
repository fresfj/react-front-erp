/**
 * fullScreenModal: PDV barcode scan. Cart handlers come from the in-memory
 * POS session so the scan route can update the bill while the tab stays
 * mounted underneath.
 */

import { useCallback, useSyncExternalStore } from 'react';
import { Redirect, useRouter } from 'expo-router';

import { useWaiterSession } from '@/auth/session';
import { PosScanView } from '@/components/pos-scan-view';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { SheetStatus } from '@/components/sheet-status';
import { useI18n } from '@/i18n';
import {
  getPosScanSession,
  subscribePosScanSession,
} from '@/state/pos-scan-session';

// ----------------------------------------------------------------------

export default function PosScanScreen() {
  return (
    <SheetAuthGate>
      <PosScanBody />
    </SheetAuthGate>
  );
}

function PosScanBody() {
  const router = useRouter();
  const { canPos, loading } = useWaiterSession();
  const { t } = useI18n();
  const session = useSyncExternalStore(
    subscribePosScanSession,
    getPosScanSession,
    getPosScanSession
  );

  const close = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/(app)/pos');
  }, [router]);

  if (loading) {
    return <SheetStatus loading onClose={close} tableId="" title={t('pos.scanTitle')} />;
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
        title={t('pos.scanTitle')}
      />
    );
  }

  return (
    <PosScanView
      onClear={session.onClear}
      onClose={close}
      onCode={session.onCode}
      onDecrease={session.onDecrease}
      onIncrease={session.onIncrease}
      rows={session.rows}
    />
  );
}
