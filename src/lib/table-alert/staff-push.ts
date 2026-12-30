import { doc, setDoc, arrayUnion } from 'firebase/firestore';
import { getToken, onMessage, isSupported, getMessaging } from 'firebase/messaging';

import { CONFIG } from 'src/config-global';
import { firebaseApp } from 'src/lib/firebase';
import { enterpriseCollection } from 'src/api/firestore/paths';

import { vibrateStaffDevice, showStaffTableAlertNotification } from './staff-table-alert';

// ----------------------------------------------------------------------

function nowIso(): string {
  return new Date().toISOString();
}

export async function saveStaffPushToken(
  enterpriseId: string,
  uid: string,
  token: string
): Promise<void> {
  const cleanToken = token.trim();
  if (!enterpriseId || !uid || !cleanToken) return;

  await setDoc(
    doc(enterpriseCollection(enterpriseId, 'members'), uid),
    {
      fcmTokens: arrayUnion(cleanToken),
      fcmUpdatedAt: nowIso(),
    },
    { merge: true }
  );
}

export async function registerStaffPushNotifications(
  enterpriseId: string,
  uid: string
): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (!(await isSupported().catch(() => false))) return null;

  const {vapidKey} = CONFIG.firebase;
  if (!vapidKey) return null;

  try {
    const messaging = getMessaging(firebaseApp);
    const registration = await navigator.serviceWorker.ready;
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    if (!token) return null;
    await saveStaffPushToken(enterpriseId, uid, token);
    return token;
  } catch {
    return null;
  }
}

export async function listenForegroundStaffPush(): Promise<() => void> {
  if (typeof window === 'undefined') return () => undefined;
  if (!(await isSupported().catch(() => false))) return () => undefined;

  try {
    const messaging = getMessaging(firebaseApp);
    return onMessage(messaging, (payload) => {
      vibrateStaffDevice();
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') return;
      showStaffTableAlertNotification({
        id: payload.data?.alertId,
        tableId: payload.data?.tableId,
        tableNumber: payload.data?.tableNumber,
        type: payload.data?.type,
        customerName: payload.notification?.body || payload.data?.body,
      }).catch(() => undefined);
    });
  } catch {
    return () => undefined;
  }
}
