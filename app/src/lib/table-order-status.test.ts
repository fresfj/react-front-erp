import { describe, expect, it } from 'vitest';

import {
  canDeliverTableOrder,
  needsDeliverConfirm,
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
  it('allows kitchen and ready, refuses delivered', () => {
    expect(canDeliverTableOrder('ready')).toBe(true);
    expect(canDeliverTableOrder('preparing')).toBe(true);
    expect(canDeliverTableOrder('accepted')).toBe(true);
    expect(canDeliverTableOrder('out_for_delivery')).toBe(true);
    expect(canDeliverTableOrder('delivered')).toBe(false);
  });
});

describe('needsDeliverConfirm', () => {
  it('asks confirm unless the order is ready', () => {
    expect(needsDeliverConfirm('ready')).toBe(false);
    expect(needsDeliverConfirm('preparing')).toBe(true);
    expect(needsDeliverConfirm('accepted')).toBe(true);
    expect(needsDeliverConfirm('out_for_delivery')).toBe(true);
    expect(needsDeliverConfirm('delivered')).toBe(false);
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