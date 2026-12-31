import { initializeApp, getApps } from 'firebase/app';
import { getAuth, initializeAuth, getReactNativePersistence } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

import { firebaseAuthStorage } from './secure-store-adapter';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  databaseURL: process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL,
};

// Avoid re-initialising in fast-refresh cycles.
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

// Guard against auth/already-initialized on Fast Refresh cycles.
// Native session persists through an AsyncStorage-compatible SecureStore adapter.
export const auth = (() => {
  try {
    return initializeAuth(app, {
      persistence: getReactNativePersistence(firebaseAuthStorage),
    });
  } catch {
    return getAuth(app);
  }
})();

export const db = getFirestore(app);

export const functions = getFunctions(app);

export default app;
