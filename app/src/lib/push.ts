/**
 * app/src/lib/push.ts
 *
 * Native push-notification registration and Android channel setup.
 *
 * members.fcmTokens must store FCM registration tokens. On iOS,
 * expo-notifications getDevicePushTokenAsync() returns an APNs token, which
 * functions/table-alerts.js cannot send via sendEachForMulticast.
 *
 * FCM tokens come from @react-native-firebase/messaging getToken().
 * expo-notifications stays for permission, Android channel, foreground
 * handler, and tap navigation.
 *
 * Expo Go / missing native modules: catch and skip. Firestore listener
 * still covers in-app alerts.
 */

import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { arrayUnion, doc, setDoc } from 'firebase/firestore';
import { Platform } from 'react-native';

import { db } from '@/lib/firebase';

// ----------------------------------------------------------------------

function nowIso(): string {
  return new Date().toISOString();
}

async function getFcmRegistrationToken(): Promise<string | null> {
  const messagingMod = await import('@react-native-firebase/messaging');
  const messaging = messagingMod.getMessaging();
  if (Platform.OS === 'ios') {
    await messagingMod.registerDeviceForRemoteMessages(messaging);
  }
  const token = await messagingMod.getToken(messaging);
  const clean = typeof token === 'string' ? token.trim() : '';
  return clean || null;
}

// ----------------------------------------------------------------------
// Android channel
// ----------------------------------------------------------------------

/** Creates (or updates) the high-importance "table-alerts" Android channel. */
export async function createTableAlertsChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('table-alerts', {
    importance: AndroidImportance.HIGH,
    lightColor: '#1a56db',
    name: 'Alertas de Mesa',
    sound: 'default',
    vibrationPattern: [220, 80, 220, 80, 420],
  });
}

// ----------------------------------------------------------------------
// Token persistence (mirrors web src/lib/table-alert/staff-push.ts)
// ----------------------------------------------------------------------

/** Merge the native FCM registration token into the signed-in member doc. */
export async function saveNativePushToken(
  enterpriseId: string,
  uid: string,
  token: string
): Promise<void> {
  const cleanToken = token.trim();
  if (!enterpriseId || !uid || !cleanToken) return;

  await setDoc(
    doc(db, 'enterprises', enterpriseId, 'members', uid),
    { fcmTokens: arrayUnion(cleanToken), fcmUpdatedAt: nowIso() },
    { merge: true }
  );
}

// ----------------------------------------------------------------------
// Registration entry point
// ----------------------------------------------------------------------

/**
 * Request notification permission, obtain the FCM registration token
 * and merge it into the member document.
 *
 * Returns immediately (no-op) when:
 *  – running on web
 *  – running on a simulator / emulator (Device.isDevice is false)
 *  – permission is denied (app remains usable via Firestore listener)
 */
export async function registerPushNotifications(
  enterpriseId: string,
  uid: string
): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!Device.isDevice) return;

  await createTableAlertsChannel();

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') return;

  try {
    const token = await getFcmRegistrationToken();
    if (!token) return;
    await saveNativePushToken(enterpriseId, uid, token);
  } catch {
    // Native Firebase modules unavailable (Expo Go) or google-services missing.
    // The app remains fully functional via Firestore listener.
  }
}
