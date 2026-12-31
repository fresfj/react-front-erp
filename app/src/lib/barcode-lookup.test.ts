import { describe, expect, it } from 'vitest';

import { findProductByBarcode, SCAN_REPEAT_MS, shouldAcceptScan } from './barcode-lookup';

describe('findProductByBarcode', () => {
  it('matches ean or sku', () => {
    const products = [{ id: '1', ean: '789', sku: 'ACAI', active: true }];
    expect(findProductByBarcode(products as never, '789')?.id).toBe('1');
    expect(findProductByBarcode(products as never, 'acai')?.id).toBe('1');
  });
});

describe('shouldAcceptScan', () => {
  it('blocks the same code until 1500ms or absence', () => {
    expect(SCAN_REPEAT_MS).toBe(1500);
    const first = shouldAcceptScan({ lastCode: null, lastAcceptedAt: 0, present: false }, '789', 1000);
    expect(first.accept).toBe(true);
    const again = shouldAcceptScan(first.next, '789', 1200);
    expect(again.accept).toBe(false);
  });
});
