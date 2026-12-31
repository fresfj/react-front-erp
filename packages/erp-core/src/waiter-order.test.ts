import { describe, expect, it } from 'vitest';

import { isValidWaiterTableOrder } from './waiter-order';

const valid = {
  orderSource: 'waiter',
  deliveryType: 'table',
  items: [{ productId: 'p1' }],
  subtotal: 10,
  total: 10,
  customerName: 'Mesa 01 · Ana',
  notes: 'sem gelo',
};

describe('isValidWaiterTableOrder', () => {
  it('accepts a waiter table order', () => {
    expect(isValidWaiterTableOrder(valid)).toBe(true);
  });

  it('rejects empty items or wrong source', () => {
    expect(isValidWaiterTableOrder({ ...valid, items: [] })).toBe(false);
    expect(isValidWaiterTableOrder({ ...valid, orderSource: 'table_qr' })).toBe(false);
  });
});