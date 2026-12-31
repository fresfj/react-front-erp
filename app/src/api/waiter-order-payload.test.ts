import { describe, expect, it } from 'vitest';

import { isValidWaiterTableOrder } from '@erp/core';

import { buildWaiterOrderDoc } from './waiter-order-payload';

describe('buildWaiterOrderDoc', () => {
  it('sets kitchen fields required by rules and Kanban', () => {
    const result = buildWaiterOrderDoc({
      code: 'MS-01-ABCD',
      tableId: 't1',
      tableNumber: '01',
      sessionId: 's1',
      waiterUid: 'u1',
      waiterName: 'Bia',
      customerName: 'Ana',
      items: [
        {
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'AC',
          unit: 'un',
          qty: 1,
          unitPrice: 10,
          lineTotal: 10,
        },
      ],
      notes: 'sem granola',
      nowIso: '2026-12-30T12:00:00.000Z',
    });

    expect(result.orderSource).toBe('waiter');
    expect(result.deliveryType).toBe('table');
    expect(result.fulfillmentStatus).toBe('preparing');
    expect(result.status).toBe('accepted');
    expect(result.customerName).toBe('Mesa 01 · Ana');
  });

  it('omits name prefix when customerName is absent', () => {
    const result = buildWaiterOrderDoc({
      code: 'MS-02-WXYZ',
      tableId: 't2',
      tableNumber: '02',
      sessionId: 's2',
      waiterUid: 'u1',
      waiterName: 'Bia',
      items: [
        {
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'AC',
          unit: 'un',
          qty: 2,
          unitPrice: 10,
          lineTotal: 20,
        },
      ],
      nowIso: '2026-12-30T12:00:00.000Z',
    });

    expect(result.customerName).toBe('Mesa 02');
    expect(result.subtotal).toBe(20);
    expect(result.total).toBe(20);
    expect(result.notes).toBeUndefined();
  });

  it('passes isValidWaiterTableOrder', () => {
    const result = buildWaiterOrderDoc({
      code: 'MS-03-TEST',
      tableId: 't3',
      tableNumber: '03',
      sessionId: 's3',
      waiterUid: 'u1',
      waiterName: 'Carlos',
      customerName: 'Beth',
      items: [
        {
          productId: 'p2',
          productName: 'Combo',
          productSku: 'CB',
          unit: 'un',
          qty: 1,
          unitPrice: 25,
          lineTotal: 25,
        },
      ],
      nowIso: '2026-12-30T12:00:00.000Z',
    });

    expect(isValidWaiterTableOrder(result)).toBe(true);
  });
});
