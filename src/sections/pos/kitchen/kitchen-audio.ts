import { readSoundEnabled } from 'src/lib/sound/sound-storage';

export type AudioUnlockState = 'running' | 'suspended' | 'unsupported';

type ToneSpec = {
  frequency: number;
  startOffsetSec: number;
  durationSec: number;
  gain: number;
  type?: OscillatorType;
};

type AudioStateListener = (state: AudioUnlockState) => void;

// ----------------------------------------------------------------------

let sharedAudioCtx: AudioContext | null = null;
const listeners = new Set<AudioStateListener>();

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return ctor || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    sharedAudioCtx.addEventListener('statechange', () => {
      notifyListeners();
    });
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function getAudioUnlockState(): AudioUnlockState {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return 'unsupported';
  if (!sharedAudioCtx) return 'suspended';
  return sharedAudioCtx.state === 'running' ? 'running' : 'suspended';
}

function notifyListeners() {
  const state = getAudioUnlockState();
  listeners.forEach((cb) => cb(state));
}

export function subscribeAudioUnlockState(cb: AudioStateListener): () => void {
  listeners.add(cb);
  cb(getAudioUnlockState());
  return () => {
    listeners.delete(cb);
  };
}

export async function unlockKitchenAudio(): Promise<AudioUnlockState> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) {
    notifyListeners();
    return 'unsupported';
  }
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  } catch {
    // Browser autoplay restriction still active until user gesture
  }
  const state = getAudioUnlockState();
  notifyListeners();
  return state;
}

export function attachAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleGesture = () => {
    unlockKitchenAudio().catch(() => {});
  };

  window.addEventListener('pointerdown', handleGesture, { passive: true });
  window.addEventListener('keydown', handleGesture, { passive: true });

  return () => {
    window.removeEventListener('pointerdown', handleGesture);
    window.removeEventListener('keydown', handleGesture);
  };
}

async function playToneSequence(tones: ToneSpec[]): Promise<boolean> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    notifyListeners();
    if (ctx.state !== 'running') return false;

    const baseTime = ctx.currentTime + 0.02;
    tones.forEach((tone) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone.type || 'sine';
      osc.frequency.setValueAtTime(tone.frequency, baseTime + tone.startOffsetSec);

      const start = baseTime + tone.startOffsetSec;
      const end = start + tone.durationSec;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(tone.gain, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    });
    return true;
  } catch {
    notifyListeners();
    return false;
  }
}

/**
 * Sino agudo triplo bem audível para chegada de novo pedido na fila da cozinha / praça.
 */
export function playNewOrderChime(): Promise<boolean> {
  if (!readSoundEnabled()) return Promise.resolve(false);
  return playToneSequence([
    { frequency: 880, startOffsetSec: 0, durationSec: 0.16, gain: 0.24, type: 'triangle' },
    { frequency: 1108.73, startOffsetSec: 0.14, durationSec: 0.18, gain: 0.26, type: 'triangle' },
    { frequency: 1318.51, startOffsetSec: 0.28, durationSec: 0.34, gain: 0.28, type: 'sine' },
  ]);
}

/**
 * Campainha dupla ascendente para TV de Retirada e Entregadores quando pedido fica PRONTO.
 */
export function playOrderReadyChime(): Promise<boolean> {
  if (!readSoundEnabled()) return Promise.resolve(false);
  return playToneSequence([
    { frequency: 587.33, startOffsetSec: 0, durationSec: 0.2, gain: 0.24, type: 'sine' },
    { frequency: 880, startOffsetSec: 0.18, durationSec: 0.32, gain: 0.26, type: 'sine' },
    { frequency: 587.33, startOffsetSec: 0.56, durationSec: 0.18, gain: 0.2, type: 'sine' },
    { frequency: 880, startOffsetSec: 0.72, durationSec: 0.38, gain: 0.26, type: 'sine' },
  ]);
}

/**
 * Anúncio falado opcional em PT-BR para TV de Retirada no balcão/salão.
 */
export function announcePickupReady(code: string, customerName?: string): void {
  if (!readSoundEnabled()) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const cleanCode = String(code || '').replace(/^#/, '').trim();
    const cleanName = String(customerName || '').trim();
    const text = cleanName
      ? `Pedido ${cleanCode}, ${cleanName}, pronto para retirada.`
      : `Pedido ${cleanCode} pronto para retirada.`;

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = 0.96;
    utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis failures on restricted browsers
  }
}
