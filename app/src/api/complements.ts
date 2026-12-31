/**
 * app/src/api/complements.ts
 *
 * Mirrors web src/api/firestore/product-complements.ts listComplementGroups.
 * Types defined locally to avoid importing from web-only sections.
 */

import { getDocs } from 'firebase/firestore';

import { enterpriseCollection } from './paths';

// ----------------------------------------------------------------------
// Types (mirrors web ComplementGroup / ComplementOption)
// ----------------------------------------------------------------------

export type ComplementPricingMode = 'per_option' | 'same_price';

export type ComplementOption = {
  id: string;
  name: string;
  description?: string;
  imageUrl?: string;
  price: number;
  active: boolean;
};

export type ComplementGroup = {
  id: string;
  name: string;
  active: boolean;
  pricingMode: ComplementPricingMode;
  uniformPrice: number;
  required: boolean;
  allowMultiple: boolean;
  minSelections: number;
  maxSelections: number;
  allowRepeat: boolean;
  options: ComplementOption[];
  productIds: string[];
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

// ----------------------------------------------------------------------
// Mappers
// ----------------------------------------------------------------------

function mapOption(raw: unknown): ComplementOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const id = String(rec.id ?? '').trim();
  const name = String(rec.name ?? '').trim();
  if (!id || !name) return null;

  return {
    id,
    name,
    description: rec.description ? String(rec.description) : undefined,
    imageUrl: rec.imageUrl ? String(rec.imageUrl) : undefined,
    price:
      typeof rec.price === 'number' && Number.isFinite(rec.price) ? Math.max(0, rec.price) : 0,
    active: rec.active !== false,
  };
}

function mapComplementGroup(id: string, data: Record<string, unknown>): ComplementGroup {
  const pricingMode: ComplementPricingMode =
    data.pricingMode === 'same_price' ? 'same_price' : 'per_option';

  const required = data.required === true;
  const allowMultiple = data.allowMultiple === true;
  const rawMin = typeof data.minSelections === 'number' ? data.minSelections : 0;
  const rawMax = typeof data.maxSelections === 'number' ? data.maxSelections : 1;

  // Normalise: minSelections <= maxSelections; required implies min >= 1
  const minSelections = required ? Math.max(1, rawMin) : Math.max(0, rawMin);
  const maxSelections = allowMultiple ? Math.max(rawMax, minSelections) : 1;

  const options = Array.isArray(data.options)
    ? data.options.map(mapOption).filter((o): o is ComplementOption => o !== null)
    : [];

  const productIds = Array.isArray(data.productIds)
    ? Array.from(new Set(data.productIds.map((pid) => String(pid)).filter(Boolean)))
    : [];

  return {
    id,
    name: String(data.name ?? ''),
    active: data.active !== false,
    pricingMode,
    uniformPrice:
      typeof data.uniformPrice === 'number' && Number.isFinite(data.uniformPrice)
        ? Math.max(0, data.uniformPrice)
        : 0,
    required,
    allowMultiple,
    minSelections,
    maxSelections,
    allowRepeat: data.allowRepeat === true,
    options,
    productIds,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    createdAt: String(data.createdAt ?? ''),
    updatedAt: String(data.updatedAt ?? ''),
  };
}

// ----------------------------------------------------------------------

/**
 * List all complement groups, sorted by sortOrder then name.
 * Mirrors web listComplementGroups.
 */
export async function listComplementGroups(enterpriseId: string): Promise<ComplementGroup[]> {
  const snap = await getDocs(enterpriseCollection(enterpriseId, 'complementGroups'));
  const rows = snap.docs.map((d) =>
    mapComplementGroup(d.id, d.data() as Record<string, unknown>)
  );
  rows.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'pt-BR'));
  return rows;
}
