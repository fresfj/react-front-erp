import { describe, expect, it } from 'vitest';

import { resolveTableCardVisual } from './table-card-visual';

describe('resolveTableCardVisual', () => {
  it('marks a free table as free with empty total', () => {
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
      statusKind: 'free',
      borderKind: 'free',
      iconKind: 'free',
      totalKind: 'empty',
    });
  });

  it('marks an occupied table as occupied with amount total', () => {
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
      statusKind: 'occupied',
      borderKind: 'occupied',
      iconKind: 'occupied',
      totalKind: 'amount',
    });
  });

  it('treats open sessions as occupied even when status is available', () => {
    expect(
      resolveTableCardVisual({
        status: 'available',
        openSessionsCount: 1,
        tableTotal: 0,
      })
    ).toMatchObject({
      isOccupied: true,
      statusKind: 'occupied',
      borderKind: 'occupied',
      iconKind: 'occupied',
    });
  });

  it('lets a pending call win over occupied status', () => {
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
      statusKind: 'alert',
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
      })
    ).toMatchObject({
      hasAlert: false,
      statusKind: 'free',
    });
  });
});
