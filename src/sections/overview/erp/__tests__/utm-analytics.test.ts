import type { OnlineOrder } from 'src/api/firestore/online-orders';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import { computeUtmAttribution } from '../utm-analytics';

// ----------------------------------------------------------------------

const BOUNDS_DEC = {
  start: dayjs('2026-12-01').startOf('day'),
  end: dayjs('2026-12-31').endOf('day'),
};

function makeOrder(partial: Partial<OnlineOrder>): OnlineOrder {
  return {
    id: 'o1',
    code: 'ON-1',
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
    createdAt: '2026-12-15T12:00:00.000Z',
    updatedAt: '2026-12-15T12:00:00.000Z',
    ...partial,
  };
}

describe('utm-analytics', () => {
  it('detects zero UTM coverage when digital orders have no UTM', () => {
    const orders: OnlineOrder[] = [
      makeOrder({ id: 'o1', total: 80 }),
      makeOrder({ id: 'o2', total: 120 }),
      makeOrder({ id: 'o3', total: 90, status: 'cancelled', fulfillmentStatus: 'cancelled' }),
    ];

    const summary = computeUtmAttribution({ onlineOrders: orders, bounds: BOUNDS_DEC });
    expect(summary.totalDigitalOrders).toBe(2);
    expect(summary.ordersWithUtm).toBe(0);
    expect(summary.ordersWithoutUtm).toBe(2);
    expect(summary.utmCoveragePercent).toBe(0);
    expect(summary.rows).toHaveLength(0);
  });

  it('groups UTM orders by source / medium / campaign ordered by revenue desc', () => {
    const orders: OnlineOrder[] = [
      makeOrder({
        id: 'o1',
        total: 150,
        utm: { source: 'instagram', medium: 'bio', campaign: 'verao' },
      }),
      makeOrder({
        id: 'o2',
        total: 50,
        utm: { source: 'instagram', medium: 'bio', campaign: 'verao' },
      }),
      makeOrder({
        id: 'o3',
        total: 300,
        utm: { source: 'whatsapp', medium: 'status', campaign: 'sexta' },
      }),
      makeOrder({ id: 'o4', total: 80 }),
    ];

    const summary = computeUtmAttribution({ onlineOrders: orders, bounds: BOUNDS_DEC });
    expect(summary.totalDigitalOrders).toBe(4);
    expect(summary.ordersWithUtm).toBe(3);
    expect(summary.utmCoveragePercent).toBe(75);
    expect(summary.rows[0]).toMatchObject({
      source: 'whatsapp',
      medium: 'status',
      campaign: 'sexta',
      ordersCount: 1,
      revenue: 300,
      avgTicket: 300,
    });
    expect(summary.rows[1]).toMatchObject({
      source: 'instagram',
      medium: 'bio',
      campaign: 'verao',
      ordersCount: 2,
      revenue: 200,
      avgTicket: 100,
    });
  });
});
