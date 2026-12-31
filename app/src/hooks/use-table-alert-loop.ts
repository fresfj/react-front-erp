/**
 * Foreground table-alert loop: bell.wav every 6s and vibration pulses every 2s.
 * Mute stops sound only. Background stops both.
 */

import { useRef, useState, useEffect } from 'react';
import { AppState, Vibration } from 'react-native';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { STAFF_ALERT_VIBRATE_PATTERN } from '@erp/core';

import { useSound } from '@/hooks/use-sound';
import {
  TABLE_ALERT_SOUND_INTERVAL_MS,
  TABLE_ALERT_VIBRATE_INTERVAL_MS,
} from '@/lib/table-alert-loop';

const BELL_SOURCE = require('../../assets/sounds/bell.wav');

function pulseVibration() {
  try {
    Vibration.vibrate([...STAFF_ALERT_VIBRATE_PATTERN]);
  } catch {
    // Simulator and some OS builds reject vibration.
  }
}

export function useTableAlertLoop(shouldRing: boolean) {
  const { soundEnabled, soundReady } = useSound();
  const player = useAudioPlayer(BELL_SOURCE);
  const [audioModeReady, setAudioModeReady] = useState(false);
  const soundTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const vibrateTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const appActive = useRef(AppState.currentState === 'active');
  const playGeneration = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const applyAudioMode = async () => {
      try {
        await setAudioModeAsync({
          playsInSilentMode: true,
          shouldPlayInBackground: false,
        });
      } catch {
        // Keep vibration if the session cannot be configured; no audio error logging.
      } finally {
        if (!cancelled) {
          setAudioModeReady(true);
        }
      }
    };

    void applyAudioMode();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const clearTimers = () => {
      if (soundTimer.current) {
        clearInterval(soundTimer.current);
        soundTimer.current = null;
      }
      if (vibrateTimer.current) {
        clearInterval(vibrateTimer.current);
        vibrateTimer.current = null;
      }
    };

    const stopAll = () => {
      playGeneration.current += 1;
      clearTimers();
      try {
        player.pause();
      } catch {
        // Player may already be released.
      }
      Vibration.cancel();
    };

    const canPlaySound = soundEnabled && soundReady && audioModeReady;

    const playBell = async () => {
      if (!canPlaySound) return;
      const gen = playGeneration.current;
      try {
        await player.seekTo(0);
        if (
          gen !== playGeneration.current ||
          !appActive.current ||
          !shouldRing ||
          !soundEnabled ||
          !soundReady ||
          !audioModeReady
        ) {
          return;
        }
        player.play();
      } catch {
        // Keep vibration if playback fails; no audio error logging.
      }
    };

    const startIfNeeded = () => {
      stopAll();
      if (!shouldRing || !appActive.current) return;

      pulseVibration();
      vibrateTimer.current = setInterval(pulseVibration, TABLE_ALERT_VIBRATE_INTERVAL_MS);

      if (canPlaySound) {
        void playBell();
        soundTimer.current = setInterval(() => {
          void playBell();
        }, TABLE_ALERT_SOUND_INTERVAL_MS);
      }
    };

    startIfNeeded();

    const sub = AppState.addEventListener('change', (next) => {
      appActive.current = next === 'active';
      startIfNeeded();
    });

    return () => {
      sub.remove();
      stopAll();
    };
  }, [player, shouldRing, soundEnabled, soundReady, audioModeReady]);
}
