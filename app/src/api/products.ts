/**
 * app/src/api/products.ts
 *
 * Slim WaiterProduct type and listActiveProducts.
 * Field names mirror web src/api/firestore/products.ts mapProduct.
 */

import { getDocs } from 'firebase/firestore';

import { saveReadCache } from '@/lib/read-cache';

import { enterpriseCollection } from './paths';

// ----------------------------------------------------------------------

export type WaiterProductComboItem = {
  productId: string;
  productName: string;
  qty: number;
};

/** Slim product shape used by the waiter app. */
export type WaiterProduct = {
  id: string;
  name: string;
  sku: string;
  ean?: string;
  unit: string;
  salePrice?: number;
  costPrice?: number;
  promoActive?: boolean;
  discountType?: 'fixed' | 'percent';
  discountValue?: number;
  imageUrl?: string;
  category?: string;
  type: 'raw' | 'finished';
  active: boolean;
  isCombo?: boolean;
  comboItems?: WaiterProductComboItem[];
};

// ----------------------------------------------------------------------

function optStr(val: unknown): string | undefined {
  if (val == null || val === '') return undefined;
  return String(val);
}

function mapComboItems(raw: unknown): WaiterProductComboItem[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw
    .map((item) => {
      const rec = item as Record<string, unknown>;
      return {
        productId: String(rec.productId ?? ''),
        productName: String(rec.productName ?? ''),
        qty: Math.max(1, Number(rec.qty ?? 1)),
      };
    })
    .filter((i) => Boolean(i.productId));
}

function mapWaiterProduct(id: string, data: Record<string, unknown>): WaiterProduct {
  const discountTypeRaw = data.discountType;
  const discountType: 'fixed' | 'percent' | undefined =
    discountTypeRaw === 'fixed' ? 'fixed' : discountTypeRaw === 'percent' ? 'percent' : undefined;

  return {
    id,
    name: String(data.name ?? ''),
    sku: String(data.sku ?? ''),
    ean: optStr(data.ean),
    unit: String(data.unit ?? 'un'),
    salePrice: typeof data.salePrice === 'number' ? data.salePrice : undefined,
    costPrice: typeof data.costPrice === 'number' ? data.costPrice : undefined,
    promoActive: data.promoActive === true,
    discountType,
    discountValue: typeof data.discountValue === 'number' ? data.discountValue : undefined,
    imageUrl: optStr(data.imageUrl),
    category: optStr(data.category),
    type: data.type === 'raw' ? 'raw' : 'finished',
    active: data.active !== false,
    isCombo: data.isCombo === true,
    comboItems: mapComboItems(data.comboItems),
  };
}

// ----------------------------------------------------------------------

/**
 * List all active products for a given enterprise.
 * Mirrors web listProducts + active !== false filter.
 */
export async function listActiveProducts(enterpriseId: string): Promise<WaiterProduct[]> {
  const snap = await getDocs(enterpriseCollection(enterpriseId, 'products'));
  const rows = snap.docs
    .map((d) => mapWaiterProduct(d.id, d.data() as Record<string, unknown>))
    .filter((p) => p.active !== false);
  await saveReadCache(enterpriseId, 'products', rows);
  return rows;
}
