import type { OnlineOrder, ComplementGroup } from 'src/api/firestore/online-orders';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import { computeComplementAnalytics } from './complement-analytics';

// ----------------------------------------------------------------------

const BOUNDS = {
  start: dayjs('2026-12-20').startOf('day'),
  end: dayjs('2026-12-23').endOf('day'),
};

const GROUPS: ComplementGroup[] = [
  {
    id: 'g-toppings',
    name: 'Coberturas',
    active: true,
    required: false,
    allowMultiple: true,
    minSelections: 0,
    maxSelections: 3,
    allowRepeat: true,
    pricingMode: 'per_option',
    uniformPrice: 0,
    productIds: ['p1'],
    sortOrder: 0,
    options: [
      { id: 'opt-ninho', name: 'Leite Ninho', price: 4, active: true },
      { id: 'opt-nutella', name: 'Nutella', price: 7, active: true },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function makeOrder(overrides: Partial<OnlineOrder>): OnlineOrder {
  return {
    id: 'o1',
    code: 'ONL-1',
    status: 'accepted',
    fulfillmentStatus: 'delivered',
    customerName: 'Cliente',
    customerPhone: '11999999999',
    deliveryType: 'pickup',
    deliveryFee: 0,
    paymentMethod: 'pix',
    paymentChannel: 'online',
    paymentStatus: 'confirmed',
    items: [],
    subtotal: 0,
    total: 0,
    createdAt: '2026-12-21T15:00:00.000Z',
    updatedAt: '2026-12-21T15:00:00.000Z',
    ...overrides,
  };
}

describe('computeComplementAnalytics', () => {
  it('computes adoption rate, complement revenue, ticket lift and rankings', () => {
    const orders: OnlineOrder[] = [
      // Order 1 WITH complements: 2 bowls × (R$20 base + 1×Ninho R$4 + 1×Nutella R$7) = R$62 (R$22 complements)
      makeOrder({
        id: 'o1',
        subtotal: 62,
        total: 62,
        items: [
          {
            productId: 'p1',
            productName: 'Açaí 500ml',
            productSku: 'AC500',
            unit: 'un',
            qty: 2,
            baseUnitPrice: 20,
            unitPrice: 31,
            lineTotal: 62,
            complements: [
              {
                groupId: 'g-toppings',
                groupName: 'Coberturas',
                optionId: 'opt-ninho',
                optionName: 'Leite Ninho',
                qty: 1,
                unitPrice: 4,
              },
              {
                groupId: 'g-toppings',
                groupName: 'Coberturas',
                optionId: 'opt-nutella',
                optionName: 'Nutella',
                qty: 1,
                unitPrice: 7,
              },
            ],
          },
        ],
      }),
      // Order 2 WITHOUT complements: R$20
      makeOrder({
        id: 'o2',
        subtotal: 20,
        total: 20,
        items: [
          {
            productId: 'p1',
            productName: 'Açaí 500ml',
            productSku: 'AC500',
            unit: 'un',
            qty: 1,
            unitPrice: 20,
            lineTotal: 20,
          },
        ],
      }),
      // Cancelled order should be ignored
      makeOrder({
        id: 'o3',
        status: 'cancelled',
        subtotal: 100,
        total: 100,
      }),
    ];

    const summary = computeComplementAnalytics({
      onlineOrders: orders,
      complementGroups: GROUPS,
      bounds: BOUNDS,
    });

    expect(summary.totalOrders).toBe(2);
    expect(summary.ordersWithComplements).toBe(1);
    expect(summary.ordersWithoutComplements).toBe(1);
    expect(summary.adoptionRatePercent).toBe(50);
    expect(summary.complementsRevenue).toBe(22);
    expect(summary.avgTicketWithComplements).toBe(62);
    expect(summary.avgTicketWithoutComplements).toBe(20);
    expect(summary.ticketLiftAmount).toBe(42);
    expect(summary.ticketLiftPercent).toBe(210);
    expect(summary.groups).toHaveLength(1);
    expect(summary.groups[0].revenue).toBe(22);
    expect(summary.options).toHaveLength(2);
    expect(summary.options[0].optionId).toBe('opt-nutella');
    expect(summary.options[0].revenue).toBe(14);
    expect(summary.options[0].activeInCatalog).toBe(true);
  });
});
