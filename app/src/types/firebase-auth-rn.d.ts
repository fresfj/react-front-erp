/**
 * Augment firebase/auth to expose getReactNativePersistence for TypeScript.
 *
 * Metro resolves the "react-native" condition from @firebase/auth exports and
 * the RN bundle does export this function, but the default public .d.ts only
 * covers the browser bundle. This declaration bridges the gap so tsc is happy.
 *
 * Reference: @firebase/auth/dist/rn/index.rn.d.ts (line 30)
 */
import type { ReactNativeAsyncStorage } from '@firebase/auth';
import type { Persistence } from 'firebase/auth';

declare module 'firebase/auth' {
  /**
   * Returns a persistence object that stores auth state using
   * React Native AsyncStorage.
   */
  export function getReactNativePersistence(
    storage: ReactNativeAsyncStorage
  ): Persistence;
}
