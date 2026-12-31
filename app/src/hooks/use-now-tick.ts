import { useEffect, useState } from 'react';

const DEFAULT_TICK_MS = 30_000;

export function useNowTick(intervalMs = DEFAULT_TICK_MS) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return nowMs;
}
