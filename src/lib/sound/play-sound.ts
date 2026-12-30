import { readSoundEnabled } from './sound-storage';

export type AppSoundType = 'order' | 'error' | 'success';

type ToneSpec = {
  frequency: number;
  startOffsetSec: number;
  durationSec: number;
  gain: number;
  type?: OscillatorType;
};

let sharedCtx: AudioContext | null = null;

export function shouldPlaySound(enabled: boolean): boolean {
  return enabled;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

const SOUND_TONES: Record<AppSoundType, ToneSpec[]> = {
  order: [
    { frequency: 880, startOffsetSec: 0, durationSec: 0.14, gain: 0.22, type: 'triangle' },
    { frequency: 1174.66, startOffsetSec: 0.12, durationSec: 0.16, gain: 0.24, type: 'triangle' },
    { frequency: 1318.51, startOffsetSec: 0.26, durationSec: 0.28, gain: 0.26, type: 'sine' },
  ],
  error: [
    { frequency: 220, startOffsetSec: 0, durationSec: 0.18, gain: 0.2, type: 'square' },
    { frequency: 174.61, startOffsetSec: 0.16, durationSec: 0.24, gain: 0.18, type: 'square' },
  ],
  success: [
    { frequency: 523.25, startOffsetSec: 0, durationSec: 0.12, gain: 0.16, type: 'sine' },
    { frequency: 659.25, startOffsetSec: 0.1, durationSec: 0.12, gain: 0.18, type: 'sine' },
    { frequency: 783.99, startOffsetSec: 0.2, durationSec: 0.22, gain: 0.2, type: 'sine' },
  ],
};

export function playSound(type: AppSoundType): void {
  if (!shouldPlaySound(readSoundEnabled())) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.01;
    SOUND_TONES[type].forEach((tone) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone.type || 'sine';
      osc.frequency.setValueAtTime(tone.frequency, now + tone.startOffsetSec);
      const start = now + tone.startOffsetSec;
      const end = start + tone.durationSec;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(tone.gain, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    });
  } catch {
    // Autoplay restrictions until the first user gesture.
  }
}
