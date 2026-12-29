import { isLookupBarcode, normalizeProductBarcode } from './open-food-facts';

const EAN_CHECK_IDENTIFIER_URL = 'https://eancheck.com/barcode-identifier';
const OFF_PRODUCT_PAGE_URL = 'https://world.openfoodfacts.org/product';

function consultDigits(raw: string): string | null {
  const digits = normalizeProductBarcode(raw);
  return isLookupBarcode(digits) ? digits : null;
}

export function buildEanCheckIdentifierUrl(raw: string): string | null {
  const digits = consultDigits(raw);
  if (!digits) return null;
  return `${EAN_CHECK_IDENTIFIER_URL}?q=${digits}`;
}

export function buildOpenFoodFactsProductUrl(raw: string): string | null {
  const digits = consultDigits(raw);
  if (!digits) return null;
  return `${OFF_PRODUCT_PAGE_URL}/${digits}`;
}
