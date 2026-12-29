import { it, vi, expect, describe, afterEach } from 'vitest';

import {
  isLookupBarcode,
  normalizeProductBarcode,
  lookupOpenFoodFactsProduct,
  buildOpenFoodFactsEmptyPatch,
  buildOpenFoodFactsDescription,
} from './open-food-facts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('normalizeProductBarcode', () => {
  it('keeps digits only', () => {
    expect(normalizeProductBarcode(' 789.1000 248768 ')).toBe('7891000248768');
  });
});

describe('isLookupBarcode', () => {
  it('accepts 8, 12, 13 and 14 digits', () => {
    expect(isLookupBarcode('12345678')).toBe(true);
    expect(isLookupBarcode('123456789012')).toBe(true);
    expect(isLookupBarcode('7891000248768')).toBe(true);
    expect(isLookupBarcode('17891000248768')).toBe(true);
  });

  it('rejects other lengths', () => {
    expect(isLookupBarcode('1234567')).toBe(false);
    expect(isLookupBarcode('123456789012345')).toBe(false);
    expect(isLookupBarcode('')).toBe(false);
  });
});

describe('buildOpenFoodFactsDescription', () => {
  it('joins brand and quantity', () => {
    expect(buildOpenFoodFactsDescription('Nestlé', '41.5 g')).toBe('Nestlé · 41.5 g');
  });

  it('omits blanks', () => {
    expect(buildOpenFoodFactsDescription('Nestlé', '')).toBe('Nestlé');
    expect(buildOpenFoodFactsDescription(undefined, '1 kg')).toBe('1 kg');
    expect(buildOpenFoodFactsDescription('', '')).toBe('');
  });
});

describe('lookupOpenFoodFactsProduct', () => {
  it('maps product_name_pt over product_name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          product: {
            code: '7891000248768',
            product_name: 'KitKat',
            product_name_pt: 'KitKat BR',
            brands: 'Nestlé',
            quantity: '41.5 g',
            image_front_url: 'https://images.openfoodfacts.org/kitkat.jpg',
          },
        }),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).resolves.toEqual({
      ean: '7891000248768',
      name: 'KitKat BR',
      brands: 'Nestlé',
      quantity: '41.5 g',
      imageUrl: 'https://images.openfoodfacts.org/kitkat.jpg',
    });
  });

  it('maps product_name when product_name_pt is absent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          product: {
            code: '7891000248768',
            product_name: 'KitKat',
            brands: 'Nestlé',
            quantity: '41.5 g',
            image_front_url: 'https://images.openfoodfacts.org/kitkat.jpg',
          },
        }),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).resolves.toEqual({
      ean: '7891000248768',
      name: 'KitKat',
      brands: 'Nestlé',
      quantity: '41.5 g',
      imageUrl: 'https://images.openfoodfacts.org/kitkat.jpg',
    });
  });

  it('returns null when status is 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: 0 }),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).resolves.toBeNull();
  });

  it('throws when the HTTP response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({}),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).rejects.toThrow(
      'Open Food Facts HTTP 503'
    );
  });

  it('returns a product with an empty name when the catalog has no name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          product: {
            code: '7891000248768',
            brands: 'Nestlé',
            quantity: '41.5 g',
          },
        }),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).resolves.toEqual({
      ean: '7891000248768',
      name: '',
      brands: 'Nestlé',
      quantity: '41.5 g',
      imageUrl: undefined,
    });
  });

  it('throws when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    await expect(lookupOpenFoodFactsProduct('7891000248768')).rejects.toThrow('network down');
  });
});

describe('buildOpenFoodFactsEmptyPatch', () => {
  const found = {
    ean: '7891000248768',
    name: 'KitKat',
    brands: 'Nestlé',
    quantity: '41.5 g',
    imageUrl: 'https://images.openfoodfacts.org/kitkat.jpg',
  };

  it('fills only empty fields', () => {
    expect(
      buildOpenFoodFactsEmptyPatch(
        { name: '', sku: '', description: '', imageUrl: null },
        found
      )
    ).toEqual({
      name: 'KitKat',
      sku: '7891000248768',
      description: 'Nestlé · 41.5 g',
      imageUrl: 'https://images.openfoodfacts.org/kitkat.jpg',
    });
  });

  it('does not overwrite filled fields', () => {
    expect(
      buildOpenFoodFactsEmptyPatch(
        {
          name: 'Já preenchido',
          sku: 'SKU-1',
          description: 'Desc',
          imageUrl: 'https://cdn.example/a.webp',
        },
        found
      )
    ).toEqual({});
  });

  it('does not set name when the catalog name is empty', () => {
    expect(
      buildOpenFoodFactsEmptyPatch(
        { name: '', sku: '', description: '', imageUrl: null },
        { ean: '7891000248768', name: '', brands: 'Nestlé', quantity: '41.5 g' }
      )
    ).toEqual({
      sku: '7891000248768',
      description: 'Nestlé · 41.5 g',
    });
  });
});