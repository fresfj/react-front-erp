import type { Sale } from 'src/api/firestore/sales';
import type { Customer } from 'src/api/firestore/customers';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import { it, expect, describe } from 'vitest';

import { buildCustomerOrderHistory } from '../customer-order-history';

// ----------------------------------------------------------------------

const customer: Customer = {
  id: 'cust-1',
  name: 'Maria',
  phone: '91981223344',
  currentDebt: 0,
  active: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function sale(partial: Partial<Sale> & Pick<Sale, 'id' | 'code'>): Sale {
  return {
    items: [{ productId: 'p1', productName: 'Açaí', productSku: 'A1', unit: 'un', qty: 1, unitPrice: 10, unitCost: 4, lineTotal: 10 }],
    subtotal: 10,
    discountAmount: 0,
    discountPercent: 0,
    total: 10,
    totalCost: 4,
    grossProfit: 6,
    payments: [{ method: 'pix', amount: 10 }],
    paidAmount: 10,
    changeAmount: 0,
    status: 'completed',
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-20T12:00:00.000Z',
    ...partial,
  };
}

function order(partial: Partial<OnlineOrder> & Pick<OnlineOrder, 'id' | 'code'>): OnlineOrder {
  return {
    status: 'pending',
    fulfillmentStatus: 'pending',
    customerName: 'Maria',
    customerPhone: '(91) 98122-3344',
    deliveryType: 'pickup',
    deliveryFee: 0,
    paymentMethod: 'pix',
    paymentChannel: 'on_delivery',
    paymentStatus: 'pay_on_delivery',
    items: [],
    subtotal: 20,
    total: 20,
    createdAt: '2026-12-21T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
    ...partial,
  };
}

describe('buildCustomerOrderHistory', () => {
  it('matches PDV sales by customer id or phone and keeps online orders not yet converted', () => {
    const rows = buildCustomerOrderHistory(
      customer,
      [
        sale({ id: 's1', code: 'VD-1', customerId: 'cust-1', createdAt: '2026-12-22T10:00:00.000Z' }),
        sale({
          id: 's2',
          code: 'VD-2',
          customerPhone: '(91) 98122-3344',
          channel: 'online',
          onlineOrderId: 'o-accepted',
          createdAt: '2026-12-21T10:00:00.000Z',
        }),
        sale({ id: 's3', code: 'VD-3', customerId: 'other', customerPhone: '91999999999' }),
      ],
      [
        order({ id: 'o-pending', code: 'ON-1', status: 'pending' }),
        order({ id: 'o-accepted', code: 'ON-2', status: 'accepted', saleId: 's2' }),
      ]
    );

    expect(rows.map((row) => row.code)).toEqual(['VD-1', 'ON-1', 'VD-2']);
    expect(rows.find((row) => row.code === 'ON-1')?.statusKey).toBe('pending');
    expect(rows.find((row) => row.code === 'VD-2')?.channel).toBe('online');
  });
});
