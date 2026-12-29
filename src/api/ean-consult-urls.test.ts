import { it, expect, describe } from 'vitest';

import { buildEanCheckIdentifierUrl, buildOpenFoodFactsProductUrl } from './ean-consult-urls';

describe('buildEanCheckIdentifierUrl', () => {
  it('builds the identifier URL for 8, 12, 13 and 14 digits', () => {
    expect(buildEanCheckIdentifierUrl('12345678')).toBe(
      'https://eancheck.com/barcode-identifier?q=12345678'
    );
    expect(buildEanCheckIdentifierUrl('123456789012')).toBe(
      'https://eancheck.com/barcode-identifier?q=123456789012'
    );
    expect(buildEanCheckIdentifierUrl('7894900700015')).toBe(
      'https://eancheck.com/barcode-identifier?q=7894900700015'
    );
    expect(buildEanCheckIdentifierUrl('17891000248768')).toBe(
      'https://eancheck.com/barcode-identifier?q=17891000248768'
    );
  });

  it('strips punctuation before building the URL', () => {
    expect(buildEanCheckIdentifierUrl('789.4900 700015')).toBe(
      'https://eancheck.com/barcode-identifier?q=7894900700015'
    );
  });

  it('returns null for invalid lengths', () => {
    expect(buildEanCheckIdentifierUrl('1234567')).toBeNull();
    expect(buildEanCheckIdentifierUrl('123456789012345')).toBeNull();
    expect(buildEanCheckIdentifierUrl('')).toBeNull();
    expect(buildEanCheckIdentifierUrl('abc')).toBeNull();
  });
});

describe('buildOpenFoodFactsProductUrl', () => {
  it('builds the product page URL for 8, 12, 13 and 14 digits', () => {
    expect(buildOpenFoodFactsProductUrl('12345678')).toBe(
      'https://world.openfoodfacts.org/product/12345678'
    );
    expect(buildOpenFoodFactsProductUrl('123456789012')).toBe(
      'https://world.openfoodfacts.org/product/123456789012'
    );
    expect(buildOpenFoodFactsProductUrl('7894900700015')).toBe(
      'https://world.openfoodfacts.org/product/7894900700015'
    );
    expect(buildOpenFoodFactsProductUrl('17891000248768')).toBe(
      'https://world.openfoodfacts.org/product/17891000248768'
    );
  });

  it('strips punctuation before building the URL', () => {
    expect(buildOpenFoodFactsProductUrl('789.4900 700015')).toBe(
      'https://world.openfoodfacts.org/product/7894900700015'
    );
  });

  it('returns null for invalid lengths', () => {
    expect(buildOpenFoodFactsProductUrl('1234567')).toBeNull();
    expect(buildOpenFoodFactsProductUrl('123456789012345')).toBeNull();
    expect(buildOpenFoodFactsProductUrl('')).toBeNull();
    expect(buildOpenFoodFactsProductUrl('abc')).toBeNull();
  });
});
