import type { CashSession } from 'src/api/firestore/cash-sessions';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import { computeSystemHealth } from '../health-diagnostics';

// ----------------------------------------------------------------------

const NOW = dayjs('2026-12-23T12:00:00.000Z');

function makeOpenCash(): CashSession {
  return {
    id: 'cs1',
    code: 'CX-01',
    status: 'open',
    operatorUid: 'u1',
    operatorEmail: 'admin@test.com',
    openedAt: '2026-12-23T08:00:00.000Z',
    openingBalance: 100,
    movements: [],
    updatedAt: '2026-12-23T08:00:00.000Z',
  };
}

function makePendingOrder(createdAt: string): OnlineOrder {
  return {
    id: 'o1',
    code: 'ON-1',
    status: 'pending',
    fulfillmentStatus: 'pending',
    customerName: 'João',
    customerPhone: '91999999999',
    deliveryType: 'delivery',
    deliveryFee: 0,
    paymentMethod: 'pix',
    paymentChannel: 'online',
    paymentStatus: 'awaiting_confirmation',
    items: [],
    subtotal: 50,
    total: 50,
    createdAt,
    updatedAt: createdAt,
  };
}

describe('health-diagnostics', () => {
  it('returns healthy status with no actions when all checks pass', () => {
    const report = computeSystemHealth({
      cashSessions: [makeOpenCash()],
      onlineOrders: [],
      lowStock: [],
      expiringBatches: [],
      payablesOverdue: 0,
      receivablesOverdue: 0,
      utmSummary: {
        totalDigitalOrders: 3,
        ordersWithUtm: 2,
        ordersWithoutUtm: 1,
        utmCoveragePercent: 66.7,
        rows: [],
      },
      referenceDate: NOW,
    });

    expect(report.status).toBe('healthy');
    expect(report.criticalCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.actions).toHaveLength(0);
  });

  it('orders critical actions before warnings when cash is closed and online order is stuck', () => {
    const report = computeSystemHealth({
      cashSessions: [],
      onlineOrders: [makePendingOrder('2026-12-23T11:30:00.000Z')],
      lowStock: [
        {
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'AC-1',
          productType: 'finished',
          unit: 'L',
          currentStock: 5,
          minStock: 10,
          percentOfMin: 50,
        },
      ],
      expiringBatches: [],
      payablesOverdue: 150,
      receivablesOverdue: 0,
      utmSummary: {
        totalDigitalOrders: 5,
        ordersWithUtm: 0,
        ordersWithoutUtm: 5,
        utmCoveragePercent: 0,
        rows: [],
      },
      incompleteRecipesCount: 17,
      referenceDate: NOW,
    });

    expect(report.status).toBe('critical');
    expect(report.criticalCount).toBe(2);
    expect(report.warningCount).toBe(4);
    expect(report.actions[0].severity).toBe('critical');
    expect(report.actions[1].severity).toBe('critical');
    expect(report.actions.map((a) => a.id)).toContain('cash_closed');
    expect(report.actions.map((a) => a.id)).toContain('stuck_online_orders');
    expect(report.actions.map((a) => a.id)).toContain('missing_utm');
    expect(report.actions.map((a) => a.id)).toContain('incomplete_recipes');
  });
});
