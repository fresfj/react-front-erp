import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';

import { it, expect, describe } from 'vitest';

import { formatStockVolume, computeProductStockMetrics } from './product-stock-metrics';

function makeProduct(overrides: Partial<Product> & Pick<Product, 'id'>): Product {
  return {
    name: overrides.id,
    sku: overrides.id,
    type: 'finished',
    unit: 'un',
    active: true,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    ...overrides,
  };
}

function makeBatch(overrides: Partial<Batch> & Pick<Batch, 'id' | 'productId'>): Batch {
  return {
    lotCode: overrides.id,
    productName: overrides.productId,
    productSku: overrides.productId,
    productType: 'finished',
    unit: 'un',
    initialQty: 10,
    remainingQty: 10,
    unitCost: 2,
    active: true,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    ...overrides,
  };
}

describe('computeProductStockMetrics', () => {
  it('sums remainingQty * unitCost and ignores inactive or zero-remaining batches', () => {
    const products = [makeProduct({ id: 'p1' })];
    const batches = [
      makeBatch({ id: 'b1', productId: 'p1', remainingQty: 4, unitCost: 2.5 }),
      makeBatch({ id: 'b2', productId: 'p1', remainingQty: 3, unitCost: 10, active: false }),
      makeBatch({ id: 'b3', productId: 'p1', remainingQty: 0, unitCost: 9 }),
    ];

    expect(computeProductStockMetrics(products, batches).merchandiseValue).toBe(10);
  });

  it('counts two batches of the same product as one SKU', () => {
    const products = [makeProduct({ id: 'p1' })];
    const batches = [
      makeBatch({ id: 'b1', productId: 'p1', remainingQty: 2 }),
      makeBatch({ id: 'b2', productId: 'p1', remainingQty: 5 }),
    ];

    expect(computeProductStockMetrics(products, batches).skusWithStock).toBe(1);
  });

  it('groups volume by unit and does not mix L with un', () => {
    const products = [makeProduct({ id: 'p1' }), makeProduct({ id: 'p2', unit: 'L' })];
    const batches = [
      makeBatch({ id: 'b1', productId: 'p1', remainingQty: 40, unit: 'un' }),
      makeBatch({ id: 'b2', productId: 'p2', remainingQty: 120, unit: 'L' }),
    ];

    expect(computeProductStockMetrics(products, batches).volumeByUnit).toEqual([
      { unit: 'un', qty: 40 },
      { unit: 'L', qty: 120 },
    ]);
  });

  it('treats a blank batch unit as un', () => {
    const products = [makeProduct({ id: 'p1' })];
    const batches = [makeBatch({ id: 'b1', productId: 'p1', remainingQty: 7, unit: '  ' })];

    expect(computeProductStockMetrics(products, batches).volumeByUnit).toEqual([
      { unit: 'un', qty: 7 },
    ]);
  });

  it('counts a product with no batch only in catalog', () => {
    const products = [makeProduct({ id: 'p1' }), makeProduct({ id: 'p2' })];
    const batches = [makeBatch({ id: 'b1', productId: 'p1', remainingQty: 4, unitCost: 3 })];
    const metrics = computeProductStockMetrics(products, batches);

    expect(metrics.catalogCount).toBe(2);
    expect(metrics.skusWithStock).toBe(1);
    expect(metrics.merchandiseValue).toBe(12);
  });

  it('keeps remaining stock of an inactive product in value, volume, and SKU count', () => {
    const products = [makeProduct({ id: 'p1', active: false })];
    const batches = [makeBatch({ id: 'b1', productId: 'p1', remainingQty: 6, unitCost: 1.5, unit: 'kg' })];
    const metrics = computeProductStockMetrics(products, batches);

    expect(metrics.catalogCount).toBe(1);
    expect(metrics.merchandiseValue).toBe(9);
    expect(metrics.volumeByUnit).toEqual([{ unit: 'kg', qty: 6 }]);
    expect(metrics.skusWithStock).toBe(1);
  });

  it('counts a remaining batch even when the product is missing from the catalog list', () => {
    const metrics = computeProductStockMetrics(
      [makeProduct({ id: 'p1' })],
      [makeBatch({ id: 'b1', productId: 'orphan', remainingQty: 2, unitCost: 4 })]
    );

    expect(metrics.catalogCount).toBe(1);
    expect(metrics.skusWithStock).toBe(1);
    expect(metrics.merchandiseValue).toBe(8);
  });
});

describe('formatStockVolume', () => {
  it('returns 0 when there is no stock volume', () => {
    expect(formatStockVolume([])).toBe('0');
  });

  it('joins unit totals in helper order', () => {
    expect(
      formatStockVolume([
        { unit: 'un', qty: 40 },
        { unit: 'L', qty: 120 },
      ])
    ).toBe('40 un · 120 L');
  });
});