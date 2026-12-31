/**
 * app/src/components/cash-banner.tsx
 *
 * Shows a warning banner when no cash session is currently open.
 * Subscribes to cashSessions so ERP open/close updates the phone live.
 */

import { Alert } from '@/components/ui';
import { useWaiterSession } from '@/auth/session';
import { useCashClosed } from '@/hooks/use-cash-closed';
import { useI18n } from '@/i18n';

export function CashBanner() {
  const { enterpriseId } = useWaiterSession();
  const { t } = useI18n();
  const cashClosed = useCashClosed(enterpriseId);

  if (!cashClosed) return null;

  return <Alert severity="warning">{`⚠️ ${t('cash.closed')}`}</Alert>;
}
