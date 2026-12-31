import { describe, expect, it } from 'vitest';

import {
  canDeliverTableOrder,
  tableOrderStatusKey,
  visibleTableOrderItems,
} from './table-order-status';

describe('tableOrderStatusKey', () => {
  it('maps kitchen, ready, delivered and out_for_delivery', () => {
    expect(tableOrderStatusKey('preparing')).toBe('tables.order.preparing');
    expect(tableOrderStatusKey('accepted')).toBe('tables.order.preparing');
    expect(tableOrderStatusKey('ready')).toBe('tables.order.ready');
    expect(tableOrderStatusKey('delivered')).toBe('tables.order.delivered');
    expect(tableOrderStatusKey('out_for_delivery')).toBe('tables.order.ready');
  });
});

describe('canDeliverTableOrder', () => {
  it('allows only ready', () => {
    expect(canDeliverTableOrder('ready')).toBe(true);
    expect(canDeliverTableOrder('preparing')).toBe(false);
    expect(canDeliverTableOrder('delivered')).toBe(false);
    expect(canDeliverTableOrder('out_for_delivery')).toBe(false);
  });
});

describe('visibleTableOrderItems', () => {
  it('caps at 3 and reports extra', () => {
    const items = [
      { productName: 'A', qty: 1 },
      { productName: 'B', qty: 2 },
      { productName: 'C', qty: 1 },
      { productName: 'D', qty: 1 },
    ];
    expect(visibleTableOrderItems(items)).toEqual({
      shown: items.slice(0, 3),
      extra: 1,
    });
  });
});