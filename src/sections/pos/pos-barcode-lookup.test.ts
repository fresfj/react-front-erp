import type { Product } from 'src/api/firestore/products';

import { it, expect, describe } from 'vitest';

import {
  createScanGate,
  markScanAbsent,
  SCAN_REPEAT_MS,
  normalizeBarcode,
  shouldAcceptScan,
  findProductByBarcode,
} from './pos-barcode-lookup';

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 'p1',
    name: 'Açaí',
    sku: 'ACAI-1',
    type: 'finished',
    unit: 'UN',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('normalizeBarcode', () => {
  it('trims whitespace', () => {
    expect(normalizeBarcode('  789123  ')).toBe('789123');
  });
});

describe('findProductByBarcode', () => {
  const products = [
    makeProduct({ id: 'p1', sku: 'ACAI-1', ean: '7891000100103' }),
    makeProduct({ id: 'p2', sku: 'SKU-Z', ean: undefined, active: false }),
    makeProduct({ id: 'p3', sku: 'Cafe-200', ean: '123' }),
  ];

  it('matches EAN digits', () => {
    expect(findProductByBarcode(products, ' 7891000100103 ')?.id).toBe('p1');
  });

  it('matches SKU case-insensitively', () => {
    expect(findProductByBarcode(products, 'cafe-200')?.id).toBe('p3');
  });

  it('ignores inactive products', () => {
    expect(findProductByBarcode(products, 'SKU-Z')).toBeNull();
  });

  it('returns null for empty code', () => {
    expect(findProductByBarcode(products, '   ')).toBeNull();
  });
});

describe('shouldAcceptScan', () => {
  it('accepts the first read', () => {
    const gate = createScanGate();
    const result = shouldAcceptScan(gate, '789', 1000);
    expect(result.accept).toBe(true);
    expect(result.next.lastCode).toBe('789');
  });

  it('rejects the same code while it stays in view before 1500ms', () => {
    const first = shouldAcceptScan(createScanGate(), '789', 1000);
    const second = shouldAcceptScan(first.next, '789', 1000 + SCAN_REPEAT_MS - 1);
    expect(second.accept).toBe(false);
  });

  it('accepts the same code after 1500ms even if still in view', () => {
    const first = shouldAcceptScan(createScanGate(), '789', 1000);
    const second = shouldAcceptScan(first.next, '789', 1000 + SCAN_REPEAT_MS);
    expect(second.accept).toBe(true);
  });

  it('accepts the same code after it leaves the lens', () => {
    const first = shouldAcceptScan(createScanGate(), '789', 1000);
    const absent = markScanAbsent(first.next);
    const second = shouldAcceptScan(absent, '789', 1100);
    expect(second.accept).toBe(true);
  });
});