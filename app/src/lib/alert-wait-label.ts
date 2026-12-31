import type { LocaleKey } from '@/i18n';

import { getAlertWaitParts } from './alert-wait';

type Translate = (key: LocaleKey, params?: Record<string, string | number>) => string;

export function formatAlertWaitLabel(
  createdAt: string | undefined,
  nowMs: number,
  t: Translate
): string | null {
  if (!createdAt) return null;
  const parts = getAlertWaitParts(createdAt, nowMs);
  if (!parts) return null;
  if (parts.unit === 'now') return t('alerts.wait.now');
  if (parts.unit === 'minutes') return t('alerts.wait.minutes', { count: parts.value });
  return t('alerts.wait.hours', { count: parts.value });
}
