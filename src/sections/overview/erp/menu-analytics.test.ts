import type { Product } from 'src/api/firestore/products';
import type { OnlineOrder } from 'src/api/firestore/online-orders';
import type { StorefrontAnalyticsDailyDoc } from 'src/api/firestore/storefront-analytics';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import { computeMenuFunnel, computeMenuProductConversion } from './menu-analytics';

// ----------------------------------------------------------------------

const BOUNDS = {
  start: dayjs('2026-12-20').startOf('day'),
  end: dayjs('2026-12-23').endOf('day'),
};

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 'p1',
    name: 'Açaí 500ml',
    sku: 'AC500',
    type: 'finished',
    category: 'Açaí',
    unit: 'un',
    salePrice: 25,
    showOnline: true,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<OnlineOrder>): OnlineOrder {
  return {
    id: 'ord-1',
    code: 'ONL-001',
    status: 'accepted',
    fulfillmentStatus: 'delivered',
    customerName: 'Maria',
    customerPhone: '11999999999',
    deliveryType: 'delivery',
    deliveryFee: 5,
    paymentMethod: 'pix',
    paymentChannel: 'online',
    paymentStatus: 'confirmed',
    items: [
      {
        productId: 'p1',
        productName: 'Açaí 500ml',
        productSku: 'AC500',
        unit: 'un',
        qty: 2,
        unitPrice: 25,
        lineTotal: 50,
      },
    ],
    subtotal: 50,
    total: 55,
    createdAt: '2026-12-21T15:00:00.000Z',
    updatedAt: '2026-12-21T15:00:00.000Z',
    ...overrides,
  };
}

function makeDaily(overrides: Partial<StorefrontAnalyticsDailyDoc>): StorefrontAnalyticsDailyDoc {
  return {
    date: '2026-12-21',
    menuViews: 100,
    uniqueSessions: 80,
    productViews: 60,
    addToCartCount: 20,
    checkoutStarts: 12,
    ordersPlaced: 10,
    products: {},
    updatedAt: '2026-12-21T23:00:00.000Z',
    ...overrides,
  };
}

describe('computeMenuFunnel', () => {
  it('computes 5 funnel stages, conversion rates, daily series and biggest drop', () => {
    const dailyDocs = [
      makeDaily({ date: '2026-12-21', menuViews: 100, uniqueSessions: 70, productViews: 60, addToCartCount: 15, checkoutStarts: 12, ordersPlaced: 10 }),
      makeDaily({ date: '2026-12-10', menuViews: 999 }), // out of bounds
    ];

    const orders = [
      makeOrder({ id: 'o1', total: 50, createdAt: '2026-12-21T14:00:00.000Z' }),
      makeOrder({ id: 'o2', total: 40, createdAt: '2026-12-22T14:00:00.000Z' }),
      makeOrder({ id: 'o-cancel', status: 'cancelled', total: 100, createdAt: '2026-12-21T16:00:00.000Z' }),
    ];

    const funnel = computeMenuFunnel(dailyDocs, orders, BOUNDS);

    expect(funnel.menuViews).toBe(100);
    expect(funnel.uniqueSessions).toBe(70);
    expect(funnel.productViews).toBe(60);
    expect(funnel.addToCartCount).toBe(15);
    expect(funnel.checkoutStarts).toBe(12);
    expect(funnel.ordersCompleted).toBe(2); // ignores cancelled
    expect(funnel.onlineRevenue).toBe(90);
    expect(funnel.overallConversionRate).toBe(2);
    expect(funnel.hasTelemetry).toBe(true);
    expect(funnel.dailySeries).toHaveLength(4); // Dec 20..23
    expect(funnel.biggestDrop?.fromStep).toBe('checkout_start');
    expect(funnel.biggestDrop?.toStep).toBe('order_completed');
  });

  it('handles zero telemetry gracefully while preserving real order counts', () => {
    const funnel = computeMenuFunnel([], [makeOrder({ id: 'o1', total: 35 })], BOUNDS);

    expect(funnel.hasTelemetry).toBe(false);
    expect(funnel.ordersCompleted).toBe(1);
    expect(funnel.overallConversionRate).toBeNull();
    expect(funnel.biggestDrop).toBeNull();
  });
});

describe('computeMenuProductConversion', () => {
  it('includes all active showOnline products (even with 0 views/sales) and classifies quadrants', () => {
    const products = [
      makeProduct({ id: 'p-champ', name: 'Açaí Tradicional', salePrice: 30 }),
      makeProduct({ id: 'p-opp', name: 'Taça Premium', salePrice: 45 }),
      makeProduct({ id: 'p-prom', name: 'Creme Cupuaçu', salePrice: 28 }),
      makeProduct({ id: 'p-zero', name: 'Suco Detox', salePrice: 15 }),
      makeProduct({ id: 'p-offline', name: 'Insumo Interno', showOnline: false }),
    ];

    const dailyDocs = [
      makeDaily({
        date: '2026-12-21',
        products: {
          'p-champ': { views: 40, addToCart: 20, qtyAdded: 25, orders: 10 },
          'p-opp': { views: 50, addToCart: 4, qtyAdded: 4, orders: 0 },
          'p-prom': { views: 10, addToCart: 6, qtyAdded: 6, orders: 4 },
        },
      }),
    ];

    const orders: OnlineOrder[] = [
      ...Array.from({ length: 10 }, (_, idx) =>
        makeOrder({
          id: `c-${idx}`,
          items: [
            {
              productId: 'p-champ',
              productName: 'Açaí Tradicional',
              productSku: 'C1',
              unit: 'un',
              qty: 1,
              unitPrice: 30,
              lineTotal: 30,
            },
          ],
          subtotal: 30,
          total: 30,
        })
      ),
      ...Array.from({ length: 4 }, (_, idx) =>
        makeOrder({
          id: `pr-${idx}`,
          items: [
            {
              productId: 'p-prom',
              productName: 'Creme Cupuaçu',
              productSku: 'PR1',
              unit: 'un',
              qty: 1,
              unitPrice: 28,
              lineTotal: 28,
            },
          ],
          subtotal: 28,
          total: 28,
        })
      ),
    ];

    const result = computeMenuProductConversion({
      products,
      dailyDocs,
      onlineOrders: orders,
      bounds: BOUNDS,
    });

    // 4 active online products (excludes p-offline)
    expect(result.rows).toHaveLength(4);

    const byId = new Map(result.rows.map((r) => [r.productId, r]));
    expect(byId.get('p-champ')?.quadrant).toBe('champion');
    expect(byId.get('p-opp')?.quadrant).toBe('high_views_low_conversion');
    expect(byId.get('p-prom')?.quadrant).toBe('promising');
    expect(byId.get('p-zero')?.quadrant).toBe('low_result');

    expect(result.topSelling[0].productId).toBe('p-champ');
    expect(result.leastSelling[0].productId).toBe('p-zero');
  });
});
