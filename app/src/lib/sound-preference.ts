export const SOUND_STORAGE_KEY = '@waiter:soundEnabled';

export function parseSoundEnabled(raw: string | null): boolean {
  return raw !== '0';
}

export function serializeSoundEnabled(enabled: boolean): '1' | '0' {
  return enabled ? '1' : '0';
}
