import { useMemo, useState, useEffect, useContext, useCallback, createContext } from 'react';

import { playSound, type AppSoundType } from 'src/lib/sound/play-sound';
import { readSoundEnabled, writeSoundEnabled } from 'src/lib/sound/sound-storage';

// ----------------------------------------------------------------------

type SoundContextValue = {
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  play: (type: AppSoundType) => void;
};

const SoundContext = createContext<SoundContextValue | null>(null);

export function SoundProvider({ children }: { children: React.ReactNode }) {
  const [soundEnabled, setSoundEnabledState] = useState(() => readSoundEnabled());

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'erp.sound.enabled') {
        setSoundEnabledState(readSoundEnabled());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    writeSoundEnabled(enabled);
    setSoundEnabledState(enabled);
  }, []);

  const play = useCallback(
    (type: AppSoundType) => {
      if (!soundEnabled) return;
      playSound(type);
    },
    [soundEnabled]
  );

  const value = useMemo(
    () => ({ soundEnabled, setSoundEnabled, play }),
    [play, setSoundEnabled, soundEnabled]
  );

  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
}

export function useSoundContext() {
  const ctx = useContext(SoundContext);
  if (!ctx) {
    return {
      soundEnabled: readSoundEnabled(),
      setSoundEnabled: (enabled: boolean) => writeSoundEnabled(enabled),
      play: (type: AppSoundType) => playSound(type),
    };
  }
  return ctx;
}
