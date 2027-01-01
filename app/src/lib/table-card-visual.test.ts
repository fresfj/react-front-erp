import { describe, expect, it } from 'vitest';

import { resolveTableCardVisual } from './table-card-visual';

describe('resolveTableCardVisual', () => {
  it('keeps a free table quiet with empty total', () => {
    expect(
      resolveTableCardVisual({
        pendingAlertId: null,
        status: 'available',
        openSessionsCount: 0,
        tableTotal: 0,
      })
    ).toEqual({
      hasAlert: false,
      isOccupied: false,
      borderKind: 'quiet',
      iconKind: 'quiet',
      totalKind: 'empty',
    });
  });

  it('keeps an occupied table quiet and marks a positive total as amount', () => {
    expect(
      resolveTableCardVisual({
        pendingAlertId: undefined,
        status: 'occupied',
        openSessionsCount: 2,
        tableTotal: 86.9,
      })
    ).toEqual({
      hasAlert: false,
      isOccupied: true,
      borderKind: 'quiet',
      iconKind: 'quiet',
      totalKind: 'amount',
    });
  });

  it('treats open sessions as occupied even when status is available', () => {
    expect(
      resolveTableCardVisual({
        status: 'available',
        openSessionsCount: 1,
        tableTotal: 0,
      }).isOccupied
    ).toBe(true);
  });

  it('marks a pending call as alert and keeps empty total empty', () => {
    expect(
      resolveTableCardVisual({
        pendingAlertId: 'alert-1',
        status: 'occupied',
        openSessionsCount: 1,
        tableTotal: 0,
      })
    ).toEqual({
      hasAlert: true,
      isOccupied: true,
      borderKind: 'alert',
      iconKind: 'alert',
      totalKind: 'empty',
    });
  });

  it('ignores a blank pending alert id', () => {
    expect(
      resolveTableCardVisual({
        pendingAlertId: '',
        status: 'available',
        openSessionsCount: 0,
        tableTotal: 0,
      }).hasAlert
    ).toBe(false);
  });
});
