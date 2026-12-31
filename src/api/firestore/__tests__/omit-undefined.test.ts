import { it, expect, describe } from 'vitest';

import { omitUndefined } from '../omit-undefined';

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
  it('strips top-level undefined keys', () => {
    expect(omitUndefined({ code: 'MS-01', notes: undefined })).toEqual({ code: 'MS-01' });
  });

  it('strips nested undefined on waiter order items so Firestore can write', () => {
    const payload = omitUndefined({
      code: 'MS-01',
      items: [
        {
          productId: 'p1',
          productName: 'Açaí 1/2L Garrafa',
          productSku: 'ACAI-05',
          unit: 'un',
          qty: 1,
          unitPrice: 13,
          lineTotal: 13,
          complements: undefined,
          notes: undefined,
        },
      ],
    });

    expect(collectUndefinedPaths(payload)).toEqual([]);
    expect(payload.items).toEqual([
      {
        productId: 'p1',
        productName: 'Açaí 1/2L Garrafa',
        productSku: 'ACAI-05',
        unit: 'un',
        qty: 1,
        unitPrice: 13,
        lineTotal: 13,
      },
    ]);
  });

  it('keeps Date values intact', () => {
    const createdAt = new Date('2026-12-31T00:00:00.000Z');
    expect(omitUndefined({ createdAt, notes: undefined })).toEqual({ createdAt });
  });
});
