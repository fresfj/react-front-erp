/**
 * Pure table-alert loop rules. No React Native imports (vitest-safe).
 */

export const TABLE_ALERT_SOUND_INTERVAL_MS = 6000;
export const TABLE_ALERT_VIBRATE_INTERVAL_MS = 2000;

export type PendingAlertRef = {
  tableId: string;
  alertId: string;
};

export function collectPendingAlertRefs(
  tables: { id: string; active: boolean; pendingAlert?: { id?: string } | null }[]
): PendingAlertRef[] {
  return tables.flatMap((table) => {
    const alertId = table.pendingAlert?.id?.trim() ?? '';
    if (!table.active || !alertId) return [];
    return [{ tableId: table.id, alertId }];
  });
}

export function shouldRingTableAlerts(
  alerts: PendingAlertRef[],
  viewedTableId: string | null
): boolean {
  return alerts.some((alert) => alert.tableId !== viewedTableId);
}

export function viewedTableIdFromPath(pathname: string): string | null {
  const match = /(?:^|\/)table\/([^/?#]+)/.exec(pathname);
  const raw = match?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

const TABLE_SHEET_PATH =
  /(?:^|\/)(open-comanda|table-menu|pre-bill|complements|payment-select)(?:\/|$)/;

function firstTableIdParam(tableIdParam: string | string[] | null | undefined): string | null {
  const raw = Array.isArray(tableIdParam) ? tableIdParam[0] : tableIdParam;
  const trimmed = raw?.trim() ?? '';
  return trimmed || null;
}

export function viewedTableIdFromRoute(
  pathname: string,
  tableIdParam?: string | string[] | null
): string | null {
  const fromPath = viewedTableIdFromPath(pathname);
  if (fromPath) return fromPath;
  if (!TABLE_SHEET_PATH.test(pathname)) return null;
  return firstTableIdParam(tableIdParam);
}
