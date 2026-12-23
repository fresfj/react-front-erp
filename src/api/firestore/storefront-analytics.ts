import { httpsCallable } from 'firebase/functions';
import { query, where, getDocs, orderBy, documentId } from 'firebase/firestore';

import { FUNCTIONS } from 'src/lib/firebase';

import { enterpriseCollection } from './paths';

// ----------------------------------------------------------------------

export type StorefrontProductDailyMetrics = {
  views: number;
  addToCart: number;
  qtyAdded: number;
  orders: number;
};

export type StorefrontAnalyticsDailyDoc = {
  date: string; // YYYY-MM-DD (America/Sao_Paulo)
  menuViews: number;
  uniqueSessions: number;
  productViews: number;
  addToCartCount: number;
  checkoutStarts: number;
  ordersPlaced: number;
  products: Record<string, StorefrontProductDailyMetrics>;
  updatedAt: string;
};

export type StorefrontTelemetryEventInput =
  | { type: 'menu_view'; isNewSession?: boolean }
  | { type: 'product_view'; productId: string }
  | { type: 'add_to_cart'; productId: string; qty?: number }
  | { type: 'checkout_start' };

function toNonNegInt(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function mapProductsMap(raw: unknown): Record<string, StorefrontProductDailyMetrics> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, StorefrontProductDailyMetrics> = {};
  Object.entries(raw as Record<string, unknown>).forEach(([pid, val]) => {
    if (!pid || !val || typeof val !== 'object') return;
    const rec = val as Record<string, unknown>;
    out[pid] = {
      views: toNonNegInt(rec.views),
      addToCart: toNonNegInt(rec.addToCart),
      qtyAdded: toNonNegInt(rec.qtyAdded),
      orders: toNonNegInt(rec.orders),
    };
  });
  return out;
}

function mapDailyDoc(id: string, data: Record<string, unknown>): StorefrontAnalyticsDailyDoc {
  return {
    date: typeof data.date === 'string' && data.date.trim() ? data.date : id,
    menuViews: toNonNegInt(data.menuViews),
    uniqueSessions: toNonNegInt(data.uniqueSessions),
    productViews: toNonNegInt(data.productViews),
    addToCartCount: toNonNegInt(data.addToCartCount),
    checkoutStarts: toNonNegInt(data.checkoutStarts),
    ordersPlaced: toNonNegInt(data.ordersPlaced),
    products: mapProductsMap(data.products),
    updatedAt: String(data.updatedAt ?? ''),
  };
}

export async function listStorefrontAnalyticsDaily(
  enterpriseId: string,
  options?: { startDate?: string; endDate?: string }
): Promise<StorefrontAnalyticsDailyDoc[]> {
  const col = enterpriseCollection(enterpriseId, 'storefrontAnalyticsDaily');
  const constraints = [];
  if (options?.startDate) {
    constraints.push(where(documentId(), '>=', options.startDate));
  }
  if (options?.endDate) {
    constraints.push(where(documentId(), '<=', options.endDate));
  }
  constraints.push(orderBy(documentId(), 'asc'));

  const snap = await getDocs(query(col, ...constraints));
  return snap.docs.map((d) => mapDailyDoc(d.id, d.data() as Record<string, unknown>));
}

export async function trackStorefrontEventsCf(
  slug: string,
  events: StorefrontTelemetryEventInput[]
): Promise<{ ok: boolean; accepted?: number; skipped?: boolean }> {
  if (!slug || events.length === 0) {
    return { ok: true, accepted: 0 };
  }
  const fn = httpsCallable<
    { action: 'trackStorefrontEvents'; slug: string; events: StorefrontTelemetryEventInput[] },
    { ok: boolean; accepted?: number; skipped?: boolean }
  >(FUNCTIONS, 'erpActions');

  const res = await fn({
    action: 'trackStorefrontEvents',
    slug,
    events,
  });
  return res.data;
}
