import { describe, expect, it } from 'vitest';

import { getAlertWaitParts } from './alert-wait';

const NOW = Date.parse('2026-12-30T22:00:00.000Z');

describe('getAlertWaitParts', () => {
  it('returns now when the call is under one minute', () => {
    expect(getAlertWaitParts('2026-12-30T21:59:20.000Z', NOW)).toEqual({
      unit: 'now',
      value: 0,
    });
  });

  it('returns whole minutes for a five-minute wait', () => {
    expect(getAlertWaitParts('2026-12-30T21:55:00.000Z', NOW)).toEqual({
      unit: 'minutes',
      value: 5,
    });
  });

  it('returns whole hours after 60 minutes', () => {
    expect(getAlertWaitParts('2026-12-30T19:00:00.000Z', NOW)).toEqual({
      unit: 'hours',
      value: 3,
    });
  });

  it('returns null for an invalid timestamp', () => {
    expect(getAlertWaitParts('not-a-date', NOW)).toBeNull();
  });
});
