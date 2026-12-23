import type { Sale } from 'src/api/firestore/sales';
import type { Product } from 'src/api/firestore/products';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import { computeProductSalesPerformance } from '../product-sales-analytics';

// ----------------------------------------------------------------------

const BOUNDS_DEC = {
  start: dayjs('2026-12-01').startOf('day'),
  end: dayjs('2026-12-31').endOf('day'),
};

function makeSale(id: string, items: Sale['items']): Sale {
  const total = items.reduce((s, i) => s + i.lineTotal, 0);
  const totalCost = items.reduce((s, i) => s + i.unitCost * i.qty, 0);
  return {
    id,
    code: id,
    items,
    subtotal: total,
    discountAmount: 0,
    discountPercent: 0,
    total,
    totalCost,
    grossProfit: total - totalCost,
    payments: [{ method: 'pix', amount: total }],
    paidAmount: total,
    changeAmount: 0,
    status: 'completed',
    createdAt: '2026-12-15T12:00:00.000Z',
    updatedAt: '2026-12-15T12:00:00.000Z',
  };
}

function makeProduct(id: string, name: string, salePrice: number): Product {
  return {
    id,
    name,
    sku: id.toUpperCase(),
    type: 'finished',
    unit: 'un',
    salePrice,
    active: true,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };
}

describe('product-sales-analytics', () => {
  it('classifies products into champion / promising / low_result by cumulative revenue share', () => {
    const products: Product[] = [
      makeProduct('p1', '2x Açaí Ninho 500ml', 50),
      makeProduct('p2', 'Açaí Trufado 500ml', 30),
      makeProduct('p3', 'Açaí Tradicional', 25),
      makeProduct('p4', 'Açaí Especial', 42.9),
    ];

    const sales: Sale[] = [
      makeSale('s1', [
        {
          productId: 'p1',
          productName: '2x Açaí Ninho 500ml',
          productSku: 'P1',
          unit: 'un',
          qty: 10,
          unitPrice: 50,
          unitCost: 20,
          lineTotal: 500,
        },
        {
          productId: 'p2',
          productName: 'Açaí Trufado 500ml',
          productSku: 'P2',
          unit: 'un',
          qty: 10,
          unitPrice: 30,
          unitCost: 15,
          lineTotal: 300,
        },
        {
          productId: 'p3',
          productName: 'Açaí Tradicional',
          productSku: 'P3',
          unit: 'un',
          qty: 6,
          unitPrice: 25,
          unitCost: 10,
          lineTotal: 150,
        },
        {
          productId: 'p4',
          productName: 'Açaí Especial',
          productSku: 'P4',
          unit: 'un',
          qty: 1,
          unitPrice: 50,
          unitCost: 25,
          lineTotal: 50,
        },
      ]),
    ];

    const result = computeProductSalesPerformance({ sales, products, bounds: BOUNDS_DEC });

    expect(result.totalRevenue).toBe(1000);
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0]).toMatchObject({
      productId: 'p1',
      group: 'champion',
      revenueSharePercent: 50,
      menuPrice: 50,
      marginPercent: 60,
    });
    expect(result.rows[1]).toMatchObject({ productId: 'p2', group: 'promising' });
    expect(result.rows[2]).toMatchObject({ productId: 'p3', group: 'promising' });
    expect(result.rows[3]).toMatchObject({
      productId: 'p4',
      group: 'low_result',
      menuPrice: 42.9,
    });

    expect(result.byGroup.champion).toEqual({ count: 1, revenue: 500, sharePercent: 50 });
    expect(result.byGroup.promising).toEqual({ count: 2, revenue: 450, sharePercent: 45 });
    expect(result.byGroup.low_result).toEqual({ count: 1, revenue: 50, sharePercent: 5 });
  });
});
