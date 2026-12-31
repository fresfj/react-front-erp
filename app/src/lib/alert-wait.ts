export type AlertWaitParts =
  | { unit: 'now'; value: 0 }
  | { unit: 'minutes'; value: number }
  | { unit: 'hours'; value: number };

export function getAlertWaitParts(createdAt: string, nowMs: number): AlertWaitParts | null {
  const started = Date.parse(createdAt);
  if (!Number.isFinite(started)) return null;

  const elapsedMs = Math.max(0, nowMs - started);
  const minutes = Math.floor(elapsedMs / 60_000);

  if (minutes < 1) return { unit: 'now', value: 0 };
  if (minutes < 60) return { unit: 'minutes', value: minutes };
  return { unit: 'hours', value: Math.floor(minutes / 60) };
}
