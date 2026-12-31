/**
 * Persisted waiter color scheme. Native chrome uses Appearance.setColorScheme
 * when the host implements it; useTheme reads the stored preference.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  applyNativeColorScheme,
  parseThemePreference,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from '@/lib/theme-preference';

// ----------------------------------------------------------------------

let preference: ThemePreference | null = null;
let preferenceDirty = false;
let loadPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return preference;
}

function applyPreference(next: ThemePreference | null) {
  applyNativeColorScheme(next ?? 'auto', Appearance);
}

export function loadThemePreference(): Promise<void> {
  if (!loadPromise) {
    loadPromise = AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((raw) => {
        if (!preferenceDirty) {
          preference = parseThemePreference(raw);
          applyPreference(preference);
          emit();
        }
      })
      .catch(() => {
        emit();
      });
  }
  return loadPromise;
}

export function useThemePreference(): {
  preference: ThemePreference | null;
  setPreference: (next: ThemePreference) => void;
} {
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    loadThemePreference().catch(() => {});
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    preferenceDirty = true;
    preference = next;
    applyPreference(next);
    emit();
    AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => {});
  }, []);

  return { preference: current, setPreference };
}
