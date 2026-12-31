import { describe, expect, it } from 'vitest';

import { omitUndefined } from './omit-undefined';

// ----------------------------------------------------------------------

function collectUndefinedPaths(value: unknown, path = 'root'): string[] {
  if (value === undefined) return [path];
  if (value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectUndefinedPaths(item, `${path}[${index}]`));
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) =>
    collectUndefinedPaths(nested, `${path}.${key}`)
  );
}

describe('omitUndefined', () => {
  it('strips nested undefined on waiter cart items', () => {
    const payload = omitUndefined({
      items: [
        {
          productId: 'p1',
          productName: 'Água Mineral',
          productSku: 'AQ510',
          unit: 'un',
          qty: 1,
          unitPrice: 5.9,
          lineTotal: 5.9,
          complements: undefined,
        },
      ],
    });

    expect(collectUndefinedPaths(payload)).toEqual([]);
    expect(payload.items).toEqual([
      {
        productId: 'p1',
        productName: 'Água Mineral',
        productSku: 'AQ510',
        unit: 'un',
        qty: 1,
        unitPrice: 5.9,
        lineTotal: 5.9,
      },
    ]);
  });
});
