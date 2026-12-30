import { readSoundEnabled } from 'src/lib/sound/sound-storage';

let sharedCtx: AudioContext | null = null;

function getCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function getCtx(): AudioContext | null {
  if (sharedCtx) return sharedCtx;
  const Ctor = getCtor();
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
    return sharedCtx;
  } catch {
    return null;
  }
}

export function unlockPosScanAudio(): void {
  const ctx = getCtx();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function beep(frequency: number, durationSec: number, gainValue: number) {
  if (!readSoundEnabled()) return;
  const ctx = getCtx();
  if (!ctx) return;
  unlockPosScanAudio();
  try {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = frequency;
    gain.gain.value = gainValue;
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    oscillator.start(now);
    oscillator.stop(now + durationSec);
  } catch {
    // Browser blocked audio; sale flow continues.
  }
}

export function playPosScanSuccess(): void {
  beep(1320, 0.12, 0.05);
}

export function playPosScanError(): void {
  beep(220, 0.18, 0.06);
}
