import type { Dayjs } from 'dayjs';

import dayjs from 'dayjs';

import type { DateFilterPreset } from './types';

export type PeriodBounds = { start: Dayjs | null; end: Dayjs | null };

export const DASHBOARD_PERIOD_PRESETS: Exclude<DateFilterPreset, 'custom'>[] = [
  'today',
  'yesterday',
  '7d',
  '30d',
  'this_month',
  'last_month',
];

export const DEFAULT_PERIOD_PRESETS: Exclude<DateFilterPreset, 'custom'>[] = [
  'today',
  '7d',
  '30d',
  '90d',
  'all',
];

/** Resolve inclusive day bounds for filtering timestamps. `all` → null bounds (no filter). */
export function resolvePeriodBounds(
  preset: DateFilterPreset,
  customStart: Dayjs | null | undefined,
  customEnd: Dayjs | null | undefined,
  referenceDate?: Dayjs
): PeriodBounds {
  const now = referenceDate ?? dayjs();
  const end = now.endOf('day');

  if (preset === 'all') {
    return { start: null, end: null };
  }
  if (preset === 'today') {
    return { start: now.startOf('day'), end };
  }
  if (preset === 'yesterday') {
    const yesterday = now.subtract(1, 'day');
    return { start: yesterday.startOf('day'), end: yesterday.endOf('day') };
  }
  if (preset === '7d') {
    return { start: now.subtract(6, 'day').startOf('day'), end };
  }
  if (preset === '30d') {
    return { start: now.subtract(29, 'day').startOf('day'), end };
  }
  if (preset === 'this_month') {
    return { start: now.startOf('month'), end };
  }
  if (preset === 'last_month') {
    const prev = now.subtract(1, 'month');
    return { start: prev.startOf('month'), end: prev.endOf('month') };
  }
  if (preset === '90d') {
    return { start: now.subtract(89, 'day').startOf('day'), end };
  }
  // custom
  if (customStart && customEnd) {
    return { start: dayjs(customStart).startOf('day'), end: dayjs(customEnd).endOf('day') };
  }
  return { start: null, end: null };
}

export function isRangeExceedingMaxDays(
  start: Dayjs | null | undefined,
  end: Dayjs | null | undefined,
  maxDays: number
): boolean {
  if (!start || !end || maxDays <= 0) return false;
  const s = dayjs(start).startOf('day');
  const e = dayjs(end).startOf('day');
  if (!s.isValid() || !e.isValid() || e.isBefore(s)) return false;
  return e.diff(s, 'day') + 1 > maxDays;
}

export function isIsoInPeriodBounds(iso: string | null | undefined, bounds: PeriodBounds): boolean {
  if (!iso) return false;
  if (!bounds.start && !bounds.end) return true;
  const t = dayjs(iso);
  if (!t.isValid()) return false;
  if (bounds.start && t.isBefore(bounds.start)) return false;
  if (bounds.end && t.isAfter(bounds.end)) return false;
  return true;
}
