import type { Sale } from 'src/api/firestore/sales';
import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';
import type { ProcessingOrder } from 'src/api/firestore/processing-orders';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import { computeBomConsumptionAndStockout } from './bom-consumption';

// ----------------------------------------------------------------------

const BOUNDS = {
  start: dayjs('2026-12-20').startOf('day'),
  end: dayjs('2026-12-23').endOf('day'), // 4 days
};

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 'p1',
    name: 'Produto',
    sku: 'SKU',
    type: 'finished',
    unit: 'un',
    costPrice: 10,
    salePrice: 25,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeBatch(overrides: Partial<Batch>): Batch {
  return {
    id: 'b1',
    lotCode: 'LOT-1',
    productId: 'raw-acai',
    productName: 'Açaí Bruto',
    productSku: 'RAW1',
    productType: 'raw',
    unit: 'kg',
    initialQty: 50,
    remainingQty: 10,
    unitCost: 15,
    active: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSale(overrides: Partial<Sale>): Sale {
  return {
    id: 's1',
    code: 'VND-1',
    items: [],
    subtotal: 0,
    discountAmount: 0,
    discountPercent: 0,
    total: 0,
    totalCost: 0,
    grossProfit: 0,
    payments: [{ method: 'pix', amount: 0 }],
    paidAmount: 0,
    changeAmount: 0,
    status: 'completed',
    createdAt: '2026-12-21T15:00:00.000Z',
    updatedAt: '2026-12-21T15:00:00.000Z',
    ...overrides,
  };
}

function makeProcessingOrder(overrides: Partial<ProcessingOrder>): ProcessingOrder {
  return {
    id: 'po1',
    code: 'ORD-1',
    rawProductId: 'raw-acai',
    rawProductName: 'Açaí Bruto',
    rawProductSku: 'RAW1',
    rawUnit: 'kg',
    rawQtyUsed: 20,
    rawUnitCost: 15,
    rawTotalCost: 300,
    extraCost: 0,
    totalCost: 300,
    totalOutputQty: 20,
    outputs: [],
    status: 'completed',
    createdAt: '2026-12-22T12:00:00.000Z',
    updatedAt: '2026-12-22T12:00:00.000Z',
    ...overrides,
  };
}

describe('computeBomConsumptionAndStockout', () => {
  it('computes combined sales BOM + processing consumption, stockout days, restock suggestion and incomplete recipes', () => {
    const products: Product[] = [
      makeProduct({ id: 'raw-acai', name: 'Açaí Bruto', type: 'raw', unit: 'kg', costPrice: 15 }),
      makeProduct({ id: 'raw-copo', name: 'Copo 500ml', type: 'raw', unit: 'un', costPrice: 0.5, minStock: 50 }),
      makeProduct({
        id: 'fin-taca',
        name: 'Taça 500ml',
        type: 'finished',
        unit: 'un',
        salePrice: 30,
        recipeItems: [
          { ingredientId: 'raw-acai', ingredientName: 'Açaí Bruto', unit: 'kg', qtyPerUnit: 0.5 },
          { ingredientId: 'raw-copo', ingredientName: 'Copo 500ml', unit: 'un', qtyPerUnit: 1 },
        ],
      }),
      makeProduct({
        id: 'fin-combo',
        name: 'Combo 2 Taças',
        type: 'finished',
        isCombo: true,
        comboItems: [{ productId: 'fin-taca', productName: 'Taça 500ml', qty: 2 }],
        salePrice: 55,
      }),
      makeProduct({
        id: 'fin-sem-ficha',
        name: 'Água Mineral',
        type: 'finished',
        salePrice: 5,
      }),
    ];

    // Sales: 8 Taças (4kg acai + 8 copos) + 2 Combos (=4 Taças -> 2kg acai + 4 copos) + 4 Águas (no recipe)
    const sales: Sale[] = [
      makeSale({
        id: 's1',
        createdAt: '2026-12-21T15:00:00.000Z',
        items: [
          {
            productId: 'fin-taca',
            productName: 'Taça 500ml',
            productSku: 'T500',
            unit: 'un',
            qty: 8,
            unitPrice: 30,
            unitCost: 10,
            lineTotal: 240,
          },
          {
            productId: 'fin-combo',
            productName: 'Combo 2 Taças',
            productSku: 'CB2',
            unit: 'un',
            qty: 2,
            unitPrice: 55,
            unitCost: 20,
            lineTotal: 110,
          },
          {
            productId: 'fin-sem-ficha',
            productName: 'Água Mineral',
            productSku: 'AG',
            unit: 'un',
            qty: 4,
            unitPrice: 5,
            unitCost: 1,
            lineTotal: 20,
          },
        ],
      }),
    ];

    // Processing: +14kg acai on Dec 22 -> Total Acai = 6 + 14 = 20kg over 4 days = 5 kg/day
    const processingOrders = [makeProcessingOrder({ rawQtyUsed: 14 })];

    // Stock: Acai = 10kg (-> 2 days coverage -> critical!), Copo = 0un (-> out_of_stock!)
    const batches = [makeBatch({ productId: 'raw-acai', remainingQty: 10, unitCost: 15 })];

    const report = computeBomConsumptionAndStockout({
      products,
      sales,
      processingOrders,
      batches,
      bounds: BOUNDS,
      sourceFilter: 'all',
      targetDays: 14,
    });

    expect(report.periodDays).toBe(4);
    expect(report.dailyColumns).toHaveLength(4);

    const acaiRow = report.stockoutRows.find((r) => r.ingredientId === 'raw-acai');
    const copoRow = report.stockoutRows.find((r) => r.ingredientId === 'raw-copo');

    expect(acaiRow?.salesBomConsumed).toBe(6);
    expect(acaiRow?.processingConsumed).toBe(14);
    expect(acaiRow?.totalConsumed).toBe(20);
    expect(acaiRow?.avgDailyConsumption).toBe(5);
    expect(acaiRow?.daysOfCoverage).toBe(2);
    expect(acaiRow?.status).toBe('critical');
    // 5 kg/day * 14d = 70kg - 10kg stock = 60kg suggested buy
    expect(acaiRow?.suggestedBuyQty).toBe(60);
    expect(acaiRow?.estimatedRestockCost).toBe(900);

    expect(copoRow?.status).toBe('out_of_stock');
    expect(copoRow?.salesBomConsumed).toBe(12);
    // 3 un/day * 14d = 42, minStock = 50 -> targetNeed = 50 -> suggestedBuyQty = 50
    expect(copoRow?.suggestedBuyQty).toBe(50);

    // Recipe coverage: 2 of 3 sold products have recipes (fin-taca + fin-combo via inheritance)
    expect(report.incompleteRecipes).toHaveLength(1);
    expect(report.incompleteRecipes[0].productId).toBe('fin-sem-ficha');
    expect(report.summary.soldProductsCount).toBe(3);
    expect(report.summary.soldProductsWithRecipeCount).toBe(2);
    expect(report.summary.recipeRevenueCoveragePercent).toBe(94.59); // 350 / 370
  });

  it('respects sourceFilter = sales_bom vs processing', () => {
    const products = [
      makeProduct({ id: 'raw-1', name: 'Insumo A', type: 'raw', unit: 'kg' }),
      makeProduct({
        id: 'fin-1',
        name: 'Produto A',
        type: 'finished',
        recipeItems: [{ ingredientId: 'raw-1', ingredientName: 'Insumo A', unit: 'kg', qtyPerUnit: 2 }],
      }),
    ];
    const sales = [
      makeSale({
        items: [
          {
            productId: 'fin-1',
            productName: 'Produto A',
            productSku: 'A',
            unit: 'un',
            qty: 3,
            unitPrice: 10,
            unitCost: 5,
            lineTotal: 30,
          },
        ],
      }),
    ];
    const processingOrders = [makeProcessingOrder({ rawProductId: 'raw-1', rawQtyUsed: 10 })];

    const salesOnly = computeBomConsumptionAndStockout({
      products,
      sales,
      processingOrders,
      batches: [makeBatch({ productId: 'raw-1', remainingQty: 100 })],
      bounds: BOUNDS,
      sourceFilter: 'sales_bom',
    });

    const procOnly = computeBomConsumptionAndStockout({
      products,
      sales,
      processingOrders,
      batches: [makeBatch({ productId: 'raw-1', remainingQty: 100 })],
      bounds: BOUNDS,
      sourceFilter: 'processing',
    });

    expect(salesOnly.stockoutRows[0].totalConsumed).toBe(6);
    expect(procOnly.stockoutRows[0].totalConsumed).toBe(10);
  });
});
