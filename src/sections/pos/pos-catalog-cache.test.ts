import type { Product } from 'src/api/firestore/products';

import { it, expect, describe } from 'vitest';

import {
  readPosCatalogCache,
  writePosCatalogCache,
  createMemoryCatalogCache,
} from './pos-catalog-cache';

const product: Product = {
  id: 'p1',
  name: 'Açaí',
  sku: 'ACAI-1',
  type: 'finished',
  unit: 'UN',
  active: true,
  imageUrl: 'https://example.com/a.png',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('pos catalog cache', () => {
  it('returns null when snapshot is missing', async () => {
    const store = createMemoryCatalogCache();
    await expect(readPosCatalogCache('ent-1', store)).resolves.toBeNull();
  });

  it('hydrates the last written snapshot', async () => {
    const store = createMemoryCatalogCache();
    await writePosCatalogCache('ent-1', [product], store);
    await expect(readPosCatalogCache('ent-1', store)).resolves.toEqual([product]);
  });

  it('replaces the snapshot on rewrite', async () => {
    const store = createMemoryCatalogCache();
    await writePosCatalogCache('ent-1', [product], store);
    const next = { ...product, name: 'Açaí 500ml' };
    await writePosCatalogCache('ent-1', [next], store);
    await expect(readPosCatalogCache('ent-1', store)).resolves.toEqual([next]);
  });
});
