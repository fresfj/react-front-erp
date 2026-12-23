import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import {
  resolvePeriodBounds,
  isIsoInPeriodBounds,
  isRangeExceedingMaxDays,
} from './resolve-period-bounds';

describe('resolvePeriodBounds', () => {
  it('all returns null bounds', () => {
    expect(resolvePeriodBounds('all', null, null)).toEqual({ start: null, end: null });
  });

  it('yesterday resolves full previous calendar day', () => {
    const ref = dayjs('2026-12-23T14:30:00');
    const bounds = resolvePeriodBounds('yesterday', null, null, ref);
    expect(bounds.start?.format('YYYY-MM-DD HH:mm')).toBe('2026-12-22 00:00');
    expect(bounds.end?.format('YYYY-MM-DD HH:mm')).toBe('2026-12-22 23:59');
  });

  it('this_month resolves from day 1 to reference day', () => {
    const ref = dayjs('2026-12-23T14:30:00');
    const bounds = resolvePeriodBounds('this_month', null, null, ref);
    expect(bounds.start?.format('YYYY-MM-DD')).toBe('2026-12-01');
    expect(bounds.end?.format('YYYY-MM-DD')).toBe('2026-12-23');
  });

  it('last_month resolves full previous calendar month', () => {
    const ref = dayjs('2026-12-23T14:30:00');
    const bounds = resolvePeriodBounds('last_month', null, null, ref);
    expect(bounds.start?.format('YYYY-MM-DD')).toBe('2026-11-01');
    expect(bounds.end?.format('YYYY-MM-DD')).toBe('2026-11-30');
  });

  it('custom uses provided dates when both set', () => {
    const start = dayjs('2026-11-01');
    const end = dayjs('2026-11-15');
    const bounds = resolvePeriodBounds('custom', start, end);
    expect(bounds.start?.format('YYYY-MM-DD')).toBe('2026-11-01');
    expect(bounds.end?.format('YYYY-MM-DD')).toBe('2026-11-15');
  });
});

describe('isRangeExceedingMaxDays', () => {
  it('allows up to 31 inclusive days and blocks 32 days', () => {
    expect(isRangeExceedingMaxDays(dayjs('2026-12-01'), dayjs('2026-12-31'), 31)).toBe(false);
    expect(isRangeExceedingMaxDays(dayjs('2026-12-01'), dayjs('2027-01-01'), 31)).toBe(true);
  });

  it('returns false when dates are null or inverted', () => {
    expect(isRangeExceedingMaxDays(null, dayjs('2026-12-31'), 31)).toBe(false);
    expect(isRangeExceedingMaxDays(dayjs('2026-12-31'), dayjs('2026-12-01'), 31)).toBe(false);
  });
});

describe('isIsoInPeriodBounds', () => {
  it('passes all when bounds null', () => {
    expect(isIsoInPeriodBounds('2026-01-01T12:00:00.000Z', { start: null, end: null })).toBe(true);
  });

  it('filters outside custom range', () => {
    const bounds = resolvePeriodBounds('custom', dayjs('2026-11-01'), dayjs('2026-11-10'));
    expect(isIsoInPeriodBounds('2026-11-05T12:00:00.000Z', bounds)).toBe(true);
    expect(isIsoInPeriodBounds('2026-10-31T12:00:00.000Z', bounds)).toBe(false);
  });
});
