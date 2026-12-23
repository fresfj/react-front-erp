import type { Sale } from 'src/api/firestore/sales';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import {
  resolveDerivedSaleChannel,
  computeChannelBreakdown4Way,
} from '../channel-analytics';

// ----------------------------------------------------------------------

const BOUNDS_DEC = {
  start: dayjs('2026-12-01').startOf('day'),
  end: dayjs('2026-12-31').endOf('day'),
};

function makeSale(partial: Partial<Sale>): Sale {
  return {
    id: 's1',
    code: 'V-001',
    items: [
      {
        productId: 'p1',
        productName: 'Açaí 500ml',
        productSku: 'AC-500',
        unit: 'un',
        qty: 2,
        unitPrice: 50,
        unitCost: 20,
        lineTotal: 100,
      },
    ],
    subtotal: 100,
    discountAmount: 0,
    discountPercent: 0,
    total: 100,
    totalCost: 40,
    grossProfit: 60,
    payments: [{ method: 'pix', amount: 100 }],
    paidAmount: 100,
    changeAmount: 0,
    status: 'completed',
    createdAt: '2026-12-10T14:00:00.000Z',
    updatedAt: '2026-12-10T14:00:00.000Z',
    ...partial,
  };
}

function makeOnlineOrder(partial: Partial<OnlineOrder>): OnlineOrder {
  return {
    id: 'oo1',
    code: 'ON-001',
    status: 'accepted',
    fulfillmentStatus: 'delivered',
    customerName: 'Cliente',
    customerPhone: '91999999999',
    deliveryType: 'delivery',
    deliveryFee: 0,
    paymentMethod: 'pix',
    paymentChannel: 'online',
    paymentStatus: 'confirmed',
    orderSource: 'online_catalog',
    items: [],
    subtotal: 100,
    total: 100,
    createdAt: '2026-12-10T14:00:00.000Z',
    updatedAt: '2026-12-10T14:00:00.000Z',
    ...partial,
  };
}

describe('channel-analytics', () => {
  it('classifies sales into 4 derived channels without breaking legacy online records', () => {
    const whatsappOrder = makeOnlineOrder({ id: 'oo-wa', orderSource: 'whatsapp' });
    const orderMap = new Map<string, OnlineOrder>([[whatsappOrder.id, whatsappOrder]]);

    expect(resolveDerivedSaleChannel(makeSale({ channel: 'pos' }), orderMap)).toBe('pos');
    expect(resolveDerivedSaleChannel(makeSale({ channel: 'table' }), orderMap)).toBe('table');
    expect(
      resolveDerivedSaleChannel(makeSale({ channel: 'online', onlineOrderId: 'oo-wa' }), orderMap)
    ).toBe('order_manager');
    expect(
      resolveDerivedSaleChannel(makeSale({ channel: 'online', orderSource: 'order_manager' }), orderMap)
    ).toBe('order_manager');
    expect(resolveDerivedSaleChannel(makeSale({ channel: 'online' }), orderMap)).toBe(
      'online_catalog'
    );
  });

  it('computes 4-way channel totals, shares, margins, items and discounts/coupons', () => {
    const onlineOrders: OnlineOrder[] = [
      makeOnlineOrder({ id: 'oo-cat', orderSource: 'online_catalog' }),
      makeOnlineOrder({ id: 'oo-wa', orderSource: 'whatsapp' }),
    ];

    const sales: Sale[] = [
      makeSale({
        id: 's-pos',
        channel: 'pos',
        total: 400,
        totalCost: 160,
        discountAmount: 15,
        createdAt: '2026-12-10T12:00:00.000Z',
      }),
      makeSale({
        id: 's-table',
        channel: 'table',
        total: 200,
        totalCost: 80,
        createdAt: '2026-12-10T13:00:00.000Z',
      }),
      makeSale({
        id: 's-cat',
        channel: 'online',
        onlineOrderId: 'oo-cat',
        total: 300,
        totalCost: 120,
        couponDiscount: 10,
        createdAt: '2026-12-11T12:00:00.000Z',
      }),
      makeSale({
        id: 's-wa',
        channel: 'online',
        onlineOrderId: 'oo-wa',
        total: 100,
        totalCost: 50,
        createdAt: '2026-12-11T15:00:00.000Z',
      }),
      makeSale({
        id: 's-cancelled',
        channel: 'pos',
        total: 999,
        status: 'cancelled',
      }),
    ];

    const res = computeChannelBreakdown4Way({ sales, onlineOrders, bounds: BOUNDS_DEC });

    expect(res.totalRevenue).toBe(1000);
    expect(res.totalOrders).toBe(4);
    expect(res.totalItems).toBe(8);
    expect(res.avgTicket).toBe(250);
    expect(res.totalDiscountAndCoupons).toBe(25);
    expect(res.totalCogs).toBe(410);
    expect(res.totalGrossProfit).toBe(590);
    expect(res.totalMarginPercent).toBe(59);

    expect(res.byChannel.pos.revenueSharePercent).toBe(40);
    expect(res.byChannel.table.revenueSharePercent).toBe(20);
    expect(res.byChannel.online_catalog.revenueSharePercent).toBe(30);
    expect(res.byChannel.order_manager.revenueSharePercent).toBe(10);
    expect(res.byChannel.order_manager.marginPercent).toBe(50);

    expect(res.dailySeries).toHaveLength(2);
    expect(res.dailySeries[0]).toMatchObject({
      date: '2026-12-10',
      posRevenue: 400,
      tableRevenue: 200,
    });
    expect(res.dailySeries[1]).toMatchObject({
      date: '2026-12-11',
      onlineCatalogRevenue: 300,
      orderManagerRevenue: 100,
    });
  });
});
