export const STAFF_ALERT_VIBRATE_PATTERN = [220, 80, 220, 80, 420];

export type StaffTableAlertType = 'waiter_call' | 'bill_payment_online' | 'bill_payment_table';

export type StaffTableAlertCopyInput = {
  type?: string;
  tableNumber?: string;
  tableArea?: string;
  waiterName?: string;
  customerName?: string;
};

export type StaffPushMember = {
  uid?: string;
  role?: string;
  active?: boolean;
  permissions?: string[] | null;
  fcmTokens?: unknown;
};

export type StaffTableAlertNotice = {
  title: string;
  body: string;
};

function tableLabel(tableNumber?: string): string {
  const number = String(tableNumber || '').trim();
  return number ? `Mesa ${number}` : 'Mesa';
}

export function formatStaffTableAlertCopy(alert: StaffTableAlertCopyInput): StaffTableAlertNotice {
  const mesa = tableLabel(alert.tableNumber);
  const type = alert.type === 'bill_payment_online' || alert.type === 'bill_payment_table'
    ? alert.type
    : 'waiter_call';

  let title = `${mesa} está chamando o garçom`;
  if (type === 'bill_payment_online') title = `${mesa} está pagando online`;
  if (type === 'bill_payment_table') title = `${mesa} pediu a conta`;

  const body = alert.waiterName
    ? `Garçom da mesa: ${alert.waiterName}`
    : alert.customerName
      ? `Solicitante: ${alert.customerName}`
      : alert.tableArea
        ? `Área: ${alert.tableArea}`
        : 'Aguardando atendimento na mesa';

  return { title, body };
}

export function staffShouldReceiveTableAlert(member: StaffPushMember & { waiterUid?: string }): boolean {
  if (member.active === false) return false;
  if (member.role === 'admin' || member.role === 'gestor') return true;
  if (member.waiterUid && member.uid && member.uid === member.waiterUid) return true;
  const permissions = Array.isArray(member.permissions) && member.permissions.length > 0
    ? member.permissions
    : ['pos', 'customers', 'cash_close', 'batches_read'];
  return permissions.includes('tables') || permissions.includes('pos');
}

function readTokens(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((token) => String(token || '').trim())
    .filter(Boolean);
}

export function collectStaffPushTokens(members: StaffPushMember[], waiterUid?: string): string[] {
  const tokens = new Set<string>();
  members.forEach((member) => {
    if (!staffShouldReceiveTableAlert({ ...member, waiterUid })) return;
    readTokens(member.fcmTokens).forEach((token) => tokens.add(token));
  });
  return Array.from(tokens);
}

export function vibrateStaffDevice(
  vibrate: ((pattern: number[]) => boolean) | undefined = typeof navigator !== 'undefined'
    ? navigator.vibrate?.bind(navigator)
    : undefined
): boolean {
  if (!vibrate) return false;
  try {
    return Boolean(vibrate(STAFF_ALERT_VIBRATE_PATTERN));
  } catch {
    return false;
  }
}

export async function ensureStaffNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

type StaffNotificationOptions = NotificationOptions & {
  vibrate?: number[];
  renotify?: boolean;
};

type ShowNotificationFn = (title: string, options?: StaffNotificationOptions) => Promise<void> | void;

export async function showStaffTableAlertNotification(
  alert: StaffTableAlertCopyInput & { id?: string; tableId?: string },
  show?: ShowNotificationFn
): Promise<boolean> {
  if (typeof Notification !== 'undefined' && Notification.permission !== 'granted' && !show) {
    return false;
  }

  const copy = formatStaffTableAlertCopy(alert);
  const options: StaffNotificationOptions = {
    body: copy.body,
    icon: '/favicon/android-chrome-192x192.png',
    badge: '/favicon/android-chrome-192x192.png',
    tag: alert.id || `table-alert-${alert.tableId || alert.tableNumber || 'mesa'}`,
    renotify: true,
    requireInteraction: true,
    vibrate: STAFF_ALERT_VIBRATE_PATTERN,
    data: {
      tableId: alert.tableId || '',
      url: alert.tableId
        ? `/dashboard/pos/tables?tableId=${encodeURIComponent(alert.tableId)}`
        : '/dashboard/pos/tables',
    },
  };

  try {
    if (show) {
      await show(copy.title, options);
      return true;
    }

    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(copy.title, options);
      return true;
    }

    // Fallback when the service worker is unavailable.
    // eslint-disable-next-line no-new
    new Notification(copy.title, options);
    return true;
  } catch {
    return false;
  }
}
