/**
 * Local waiter sound preference.
 * Shared in-memory store so Account toggle and AlertBanner stay in sync.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  parseSoundEnabled,
  serializeSoundEnabled,
  SOUND_STORAGE_KEY,
} from '@/lib/sound-preference';

// ----------------------------------------------------------------------

let soundEnabled = true;
let soundReady = false;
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
  return soundEnabled;
}

function getReadySnapshot() {
  return soundReady;
}

function markSoundReady() {
  if (soundReady) return;
  soundReady = true;
  emit();
}

export function loadSoundPreference(): Promise<void> {
  if (!loadPromise) {
    loadPromise = AsyncStorage.getItem(SOUND_STORAGE_KEY)
      .then((raw) => {
        if (!preferenceDirty) {
          soundEnabled = parseSoundEnabled(raw);
        }
      })
      .catch(() => {
        // Keep the in-memory default (on) unless the waiter already toggled.
      })
      .finally(() => {
        markSoundReady();
        emit();
      });
  }
  return loadPromise;
}

export function getSoundEnabled() {
  return soundEnabled;
}

export function getSoundReady() {
  return soundReady;
}

export function useSound(): {
  soundEnabled: boolean;
  soundReady: boolean;
  setSoundEnabled: (next: boolean) => void;
} {
  const enabled = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const ready = useSyncExternalStore(subscribe, getReadySnapshot, getReadySnapshot);

  useEffect(() => {
    loadSoundPreference().catch(() => {});
  }, []);

  const setSoundEnabled = useCallback((next: boolean) => {
    preferenceDirty = true;
    soundEnabled = next;
    emit();
    AsyncStorage.setItem(SOUND_STORAGE_KEY, serializeSoundEnabled(next)).catch(() => {});
  }, []);

  return { soundEnabled: enabled, soundReady: ready, setSoundEnabled };
}
