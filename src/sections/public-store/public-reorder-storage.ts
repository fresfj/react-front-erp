import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';
import type { SelectedProductComplement } from 'src/sections/inventory/product/complement-rules';

// ----------------------------------------------------------------------

export type SavedReorderItem = {
  productId: string;
  name: string;
  qty: number;
  unitPrice: number;
  imageUrl?: string;
  complements?: SelectedProductComplement[];
  notes?: string;
};

export type SavedReorderEntry = {
  id: string;
  createdAt: string;
  total: number;
  items: SavedReorderItem[];
};

export type ReconciledReorderItem = SavedReorderItem & {
  product: PublicStorefrontProduct;
};

export type ReconciledReorderEntry = {
  id: string;
  createdAt: string;
  validItems: ReconciledReorderItem[];
  skippedCount: number;
  currentTotal: number;
};

const MAX_REORDER_ENTRIES = 5;
const STORAGE_KEY = (slug: string) => `onlineStore:recentOrders:v1:${slug}`;

function normalizeAndLimit(entries: SavedReorderEntry[]): SavedReorderEntry[] {
  const byId = new Map<string, SavedReorderEntry>();

  entries.forEach((entry) => {
    if (!entry?.id || !Array.isArray(entry.items) || entry.items.length === 0) return;
    const prev = byId.get(entry.id);
    if (!prev || (entry.createdAt || '') >= (prev.createdAt || '')) {
      byId.set(entry.id, entry);
    }
  });

  return Array.from(byId.values())
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, MAX_REORDER_ENTRIES);
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
  } catch {
    return null;
  }
  return null;
}

function writeEntries(slug: string, entries: SavedReorderEntry[]): SavedReorderEntry[] {
  const normalized = normalizeAndLimit(entries);
  const storage = getLocalStorage();
  if (slug && storage) {
    try {
      storage.setItem(STORAGE_KEY(slug), JSON.stringify(normalized));
    } catch {
      // ignore quota/private storage errors
    }
  }
  return normalized;
}

export function loadRecentReorderEntries(slug: string): SavedReorderEntry[] {
  const storage = getLocalStorage();
  if (!slug || !storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY(slug));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeAndLimit(parsed as SavedReorderEntry[]);
  } catch {
    return [];
  }
}

export function saveRecentReorderEntry(
  slug: string,
  entry: SavedReorderEntry
): SavedReorderEntry[] {
  const current = loadRecentReorderEntries(slug);
  return writeEntries(slug, [entry, ...current]);
}

export function syncRecentReorderEntries(
  slug: string,
  entries: SavedReorderEntry[]
): SavedReorderEntry[] {
  if (!entries.length) return loadRecentReorderEntries(slug);
  const current = loadRecentReorderEntries(slug);
  return writeEntries(slug, [...entries, ...current]);
}

export function reconcileReorderEntry(
  entry: SavedReorderEntry,
  catalog: PublicStorefrontProduct[]
): ReconciledReorderEntry {
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const validItems: ReconciledReorderItem[] = [];
  let skippedCount = 0;

  entry.items.forEach((item) => {
    const product = byId.get(item.productId);
    if (!product || item.qty <= 0) {
      skippedCount += 1;
      return;
    }

    const complementsSum = (item.complements || []).reduce(
      (acc, comp) => acc + (Number(comp.unitPrice) || 0) * (Number(comp.qty) || 0),
      0
    );
    const unitPrice = Math.round((product.salePrice + complementsSum) * 100) / 100;

    validItems.push({
      ...item,
      name: product.name,
      imageUrl: product.imageUrl || item.imageUrl,
      unitPrice,
      product,
    });
  });

  const currentTotal =
    Math.round(validItems.reduce((acc, item) => acc + item.unitPrice * item.qty, 0) * 100) / 100;

  return {
    id: entry.id,
    createdAt: entry.createdAt,
    validItems,
    skippedCount,
    currentTotal,
  };
}
