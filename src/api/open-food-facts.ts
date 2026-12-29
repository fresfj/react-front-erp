export type OpenFoodFactsProduct = {
  ean: string;
  name: string;
  brands?: string;
  quantity?: string;
  imageUrl?: string;
};

export type OpenFoodFactsFormSlice = {
  name: string;
  sku: string;
  description?: string;
  imageUrl?: unknown;
};

const OFF_PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product';
const OFF_FIELDS = 'code,product_name,product_name_pt,brands,quantity,image_front_url';

export function normalizeProductBarcode(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function isLookupBarcode(code: string): boolean {
  return code.length === 8 || code.length === 12 || code.length === 13 || code.length === 14;
}

export function buildOpenFoodFactsDescription(brands?: string, quantity?: string): string {
  return [brands?.trim(), quantity?.trim()].filter(Boolean).join(' · ');
}

function isBlank(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === 'string') return value.trim() === '';
  return false;
}

export function buildOpenFoodFactsEmptyPatch(
  current: OpenFoodFactsFormSlice,
  found: OpenFoodFactsProduct
): Partial<OpenFoodFactsFormSlice> {
  const patch: Partial<OpenFoodFactsFormSlice> = {};

  if (isBlank(current.name) && found.name.trim()) {
    patch.name = found.name.trim();
  }
  if (isBlank(current.sku) && found.ean) {
    patch.sku = found.ean;
  }

  const description = buildOpenFoodFactsDescription(found.brands, found.quantity);
  if (isBlank(current.description) && description) {
    patch.description = description;
  }
  if (isBlank(current.imageUrl) && found.imageUrl) {
    patch.imageUrl = found.imageUrl;
  }

  return patch;
}

export async function lookupOpenFoodFactsProduct(
  ean: string
): Promise<OpenFoodFactsProduct | null> {
  const code = normalizeProductBarcode(ean);
  const url = `${OFF_PRODUCT_URL}/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Open Food Facts HTTP ${response.status}`);
  }

  const payload = (await response.json()) as {
    status?: number;
    product?: {
      code?: string;
      product_name?: string;
      product_name_pt?: string;
      brands?: string;
      quantity?: string;
      image_front_url?: string;
    };
  };

  if (payload.status !== 1 || !payload.product) return null;

  const name = (payload.product.product_name_pt || payload.product.product_name || '').trim();
  const brands = payload.product.brands?.trim() || undefined;
  const quantity = payload.product.quantity?.trim() || undefined;
  const imageUrl = payload.product.image_front_url?.trim() || undefined;

  return {
    ean: code,
    name,
    brands,
    quantity,
    imageUrl,
  };
}