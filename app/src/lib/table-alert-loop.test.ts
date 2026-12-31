import { describe, expect, it } from 'vitest';

import {
  collectPendingAlertRefs,
  shouldRingTableAlerts,
  TABLE_ALERT_SOUND_INTERVAL_MS,
  TABLE_ALERT_VIBRATE_INTERVAL_MS,
  viewedTableIdFromPath,
  viewedTableIdFromRoute,
} from './table-alert-loop';

describe('table-alert-loop intervals', () => {
  it('locks sound at 6s and vibration at 2s', () => {
    expect(TABLE_ALERT_SOUND_INTERVAL_MS).toBe(6000);
    expect(TABLE_ALERT_VIBRATE_INTERVAL_MS).toBe(2000);
  });
});

describe('collectPendingAlertRefs', () => {
  it('keeps active tables with alert id', () => {
    expect(
      collectPendingAlertRefs([
        { id: 't1', active: true, pendingAlert: { id: 'a1' } },
        { id: 't2', active: true, pendingAlert: null },
        { id: 't3', active: false, pendingAlert: { id: 'a3' } },
        { id: 't4', active: true, pendingAlert: { id: '' } },
      ])
    ).toEqual([{ tableId: 't1', alertId: 'a1' }]);
  });
});

describe('shouldRingTableAlerts', () => {
  const one = [{ tableId: 't1', alertId: 'a1' }];
  const two = [
    { tableId: 't1', alertId: 'a1' },
    { tableId: 't2', alertId: 'a2' },
  ];

  it('stays quiet with zero alerts', () => {
    expect(shouldRingTableAlerts([], null)).toBe(false);
  });

  it('rings when one alert is unseen', () => {
    expect(shouldRingTableAlerts(one, null)).toBe(true);
  });

  it('stops when the only pending table is open', () => {
    expect(shouldRingTableAlerts(one, 't1')).toBe(false);
  });

  it('keeps ringing when another table is still pending', () => {
    expect(shouldRingTableAlerts(two, 't1')).toBe(true);
  });
});

describe('viewedTableIdFromPath', () => {
  it('reads table id from the table route', () => {
    expect(viewedTableIdFromPath('/table/abc123')).toBe('abc123');
    expect(viewedTableIdFromPath('/(app)/table/abc123')).toBe('abc123');
  });

  it('returns null outside the table screen', () => {
    expect(viewedTableIdFromPath('/')).toBeNull();
    expect(viewedTableIdFromPath('/alerts')).toBeNull();
    expect(viewedTableIdFromPath('/pos')).toBeNull();
  });
});

describe('viewedTableIdFromRoute', () => {
  it('reads table id from the mounted table route', () => {
    expect(viewedTableIdFromRoute('/table/abc123', undefined)).toBe('abc123');
    expect(viewedTableIdFromRoute('/(app)/table/abc123', 'other')).toBe('abc123');
  });

  it('keeps the table id on table formSheets', () => {
    expect(viewedTableIdFromRoute('/open-comanda', 't1')).toBe('t1');
    expect(viewedTableIdFromRoute('/table-menu', 't1')).toBe('t1');
    expect(viewedTableIdFromRoute('/pre-bill', 't1')).toBe('t1');
    expect(viewedTableIdFromRoute('/complements', 't1')).toBe('t1');
    expect(viewedTableIdFromRoute('/payment-select', 't1')).toBe('t1');
  });

  it('trims the sheet tableId param', () => {
    expect(viewedTableIdFromRoute('/open-comanda', '  t1  ')).toBe('t1');
    expect(viewedTableIdFromRoute('/table-menu', ['  t2  ', 't3'])).toBe('t2');
  });

  it('returns null on a table sheet without a tableId', () => {
    expect(viewedTableIdFromRoute('/open-comanda', undefined)).toBeNull();
    expect(viewedTableIdFromRoute('/pre-bill', '   ')).toBeNull();
    expect(viewedTableIdFromRoute('/payment-select', undefined)).toBeNull();
    expect(viewedTableIdFromRoute('/payment-select', '   ')).toBeNull();
  });

  it('returns null outside a table visit', () => {
    expect(viewedTableIdFromRoute('/', 't1')).toBeNull();
    expect(viewedTableIdFromRoute('/alerts', 't1')).toBeNull();
    expect(viewedTableIdFromRoute('/pos', 't1')).toBeNull();
  });
});
