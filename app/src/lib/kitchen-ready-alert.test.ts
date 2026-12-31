import { describe, expect, it } from 'vitest';

import {
  collectNewKitchenReady,
  kitchenReadyAlertId,
  shouldShowKitchenReadyBanner,
} from './kitchen-ready-alert';

describe('kitchenReadyAlertId', () => {
  it('prefixes the order id', () => {
    expect(kitchenReadyAlertId('ord-1')).toBe('ready:ord-1');
  });
});

describe('collectNewKitchenReady', () => {
  it('returns unseen ready orders', () => {
    const seen = new Set(['ready:a']);
    const rows = [
      { id: 'a', tableId: 't1', tableNumber: '1', code: 'A' },
      { id: 'b', tableId: 't2', tableNumber: '2', code: 'B' },
    ];
    expect(collectNewKitchenReady(seen, rows)).toEqual([
      { id: 'b', tableId: 't2', tableNumber: '2', code: 'B' },
    ]);
  });
});

describe('shouldShowKitchenReadyBanner', () => {
  it('hides the banner when that table is already open', () => {
    expect(shouldShowKitchenReadyBanner('t1', 't1')).toBe(false);
    expect(shouldShowKitchenReadyBanner('t1', 't2')).toBe(true);
    expect(shouldShowKitchenReadyBanner('t1', null)).toBe(true);
  });
});
