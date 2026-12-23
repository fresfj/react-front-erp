import type { Product } from 'src/api/firestore/products';
import type { PeriodBounds } from 'src/components/period-filter';
import type { OnlineOrder } from 'src/api/firestore/online-orders';
import type { StorefrontAnalyticsDailyDoc } from 'src/api/firestore/storefront-analytics';

import dayjs from 'dayjs';

import { isIsoInPeriodBounds } from 'src/components/period-filter';

// ----------------------------------------------------------------------

export type MenuFunnelStepKey =
  | 'menu_view'
  | 'product_view'
  | 'add_to_cart'
  | 'checkout_start'
  | 'order_completed';

export type MenuFunnelStep = {
  key: MenuFunnelStepKey;
  count: number;
  rateFromPrevious: number | null; // %
  rateFromStart: number | null; // %
};

export type MenuFunnelBottleneck = {
  fromStep: MenuFunnelStepKey;
  toStep: MenuFunnelStepKey;
  dropRatePercent: number;
  advanceRatePercent: number;
};

export type MenuDailyTrendPoint = {
  date: string; // YYYY-MM-DD
  label: string; // DD/MM
  menuViews: number;
  productViews: number;
  orders: number;
  revenue: number;
};

export type MenuFunnelSummary = {
  menuViews: number;
  uniqueSessions: number;
  productViews: number;
  addToCartCount: number;
  checkoutStarts: number;
  ordersCompleted: number;
  onlineRevenue: number;
  avgProductViewsPerVisit: number | null;
  overallConversionRate: number | null; // ordersCompleted / menuViews (%)
  checkoutCompletionRate: number | null; // ordersCompleted / checkoutStarts (%)
  steps: MenuFunnelStep[];
  biggestDrop: MenuFunnelBottleneck | null;
  dailySeries: MenuDailyTrendPoint[];
  hasTelemetry: boolean;
};

export type MenuProductQuadrant =
  | 'champion'
  | 'high_views_low_conversion'
  | 'promising'
  | 'low_result';

export type MenuProductConversionRow = {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  imageUrl?: string;
  salePrice: number;
  isOnlineActive: boolean;
  views: number;
  addToCart: number;
  qtyAdded: number;
  ordersCount: number;
  qtySold: number;
  revenue: number;
  addToCartRate: number | null;
  conversionRate: number | null;
  directOrderOnly: boolean;
  quadrant: MenuProductQuadrant;
};

export type MenuProductConversionSummary = {
  rows: MenuProductConversionRow[];
  countsByQuadrant: Record<MenuProductQuadrant, number>;
  categories: string[];
  medianViews: number;
  medianConversion: number;
  topSelling: MenuProductConversionRow[];
  leastSelling: MenuProductConversionRow[];
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function calcMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function pct(num: number, den: number): number | null {
  if (den <= 0) return null;
  return round2((num / den) * 100);
}

function getBrazilDateFromIso(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return iso.slice(0, 10);
  }
}

export function filterDailyDocsByBounds(
  dailyDocs: StorefrontAnalyticsDailyDoc[],
  bounds: PeriodBounds
): StorefrontAnalyticsDailyDoc[] {
  const startKey = bounds.start ? bounds.start.format('YYYY-MM-DD') : null;
  const endKey = bounds.end ? bounds.end.format('YYYY-MM-DD') : null;

  return dailyDocs.filter((doc) => {
    if (!doc.date) return false;
    if (startKey && doc.date < startKey) return false;
    if (endKey && doc.date > endKey) return false;
    return true;
  });
}

export function filterValidOnlineOrdersByBounds(
  onlineOrders: OnlineOrder[],
  bounds: PeriodBounds
): OnlineOrder[] {
  return onlineOrders.filter(
    (order) =>
      order.status !== 'cancelled' &&
      order.status !== 'rejected' &&
      isIsoInPeriodBounds(order.createdAt, bounds)
  );
}

// ----------------------------------------------------------------------

export function computeMenuFunnel(
  dailyDocs: StorefrontAnalyticsDailyDoc[],
  onlineOrders: OnlineOrder[],
  bounds: PeriodBounds
): MenuFunnelSummary {
  const docsInPeriod = filterDailyDocsByBounds(dailyDocs, bounds);
  const ordersInPeriod = filterValidOnlineOrdersByBounds(onlineOrders, bounds);

  let menuViews = 0;
  let uniqueSessions = 0;
  let productViews = 0;
  let addToCartCount = 0;
  let checkoutStarts = 0;
  let telemetryOrdersPlaced = 0;

  const docByDate = new Map<string, StorefrontAnalyticsDailyDoc>();
  docsInPeriod.forEach((doc) => {
    docByDate.set(doc.date, doc);
    menuViews += doc.menuViews;
    uniqueSessions += doc.uniqueSessions;
    productViews += doc.productViews;
    addToCartCount += doc.addToCartCount;
    checkoutStarts += doc.checkoutStarts;
    telemetryOrdersPlaced += doc.ordersPlaced;
  });

  const ordersByDate = new Map<string, { count: number; revenue: number }>();
  let onlineRevenue = 0;
  ordersInPeriod.forEach((order) => {
    const rev = Number(order.total || 0);
    onlineRevenue += rev;
    const key = getBrazilDateFromIso(order.createdAt);
    const cur = ordersByDate.get(key) || { count: 0, revenue: 0 };
    cur.count += 1;
    cur.revenue += rev;
    ordersByDate.set(key, cur);
  });

  const ordersCompleted =
    ordersInPeriod.length > 0 ? ordersInPeriod.length : telemetryOrdersPlaced;

  const rawSteps: Array<{ key: MenuFunnelStepKey; count: number }> = [
    { key: 'menu_view', count: menuViews },
    { key: 'product_view', count: productViews },
    { key: 'add_to_cart', count: addToCartCount },
    { key: 'checkout_start', count: checkoutStarts },
    { key: 'order_completed', count: ordersCompleted },
  ];

  const steps: MenuFunnelStep[] = rawSteps.map((step, idx) => {
    const prevCount = idx === 0 ? step.count : rawSteps[idx - 1].count;
    return {
      key: step.key,
      count: step.count,
      rateFromPrevious: idx === 0 ? (step.count > 0 ? 100 : null) : pct(step.count, prevCount),
      rateFromStart: pct(step.count, menuViews),
    };
  });

  let biggestDrop: MenuFunnelBottleneck | null = null;
  if (menuViews > 0) {
    for (let i = 1; i < steps.length; i += 1) {
      const prev = steps[i - 1];
      const curr = steps[i];
      if (prev.count > 0) {
        const advance = Math.min(100, (curr.count / prev.count) * 100);
        const drop = round2(Math.max(0, 100 - advance));
        if (!biggestDrop || drop > biggestDrop.dropRatePercent) {
          biggestDrop = {
            fromStep: prev.key,
            toStep: curr.key,
            dropRatePercent: drop,
            advanceRatePercent: round2(advance),
          };
        }
      }
    }
  }

  // Build daily series across bounds (or from observed dates if unbounded)
  const dateKeys: string[] = [];
  if (bounds.start && bounds.end) {
    let cursor = bounds.start.startOf('day');
    const last = bounds.end.startOf('day');
    let guard = 0;
    while ((cursor.isBefore(last) || cursor.isSame(last, 'day')) && guard < 95) {
      dateKeys.push(cursor.format('YYYY-MM-DD'));
      cursor = cursor.add(1, 'day');
      guard += 1;
    }
  } else {
    const allKeys = new Set<string>([
      ...Array.from(docByDate.keys()),
      ...Array.from(ordersByDate.keys()),
    ]);
    dateKeys.push(...Array.from(allKeys).sort());
  }

  const dailySeries: MenuDailyTrendPoint[] = dateKeys.map((date) => {
    const doc = docByDate.get(date);
    const ord = ordersByDate.get(date);
    return {
      date,
      label: dayjs(date).format('DD/MM'),
      menuViews: doc?.menuViews ?? 0,
      productViews: doc?.productViews ?? 0,
      orders: ord ? ord.count : doc?.ordersPlaced ?? 0,
      revenue: round2(ord?.revenue ?? 0),
    };
  });

  const hasTelemetry = menuViews > 0 || productViews > 0 || addToCartCount > 0 || checkoutStarts > 0;

  return {
    menuViews,
    uniqueSessions,
    productViews,
    addToCartCount,
    checkoutStarts,
    ordersCompleted,
    onlineRevenue: round2(onlineRevenue),
    avgProductViewsPerVisit: menuViews > 0 ? round2(productViews / menuViews) : null,
    overallConversionRate: pct(ordersCompleted, menuViews),
    checkoutCompletionRate: pct(ordersCompleted, checkoutStarts),
    steps,
    biggestDrop,
    dailySeries,
    hasTelemetry,
  };
}

// ----------------------------------------------------------------------

export function computeMenuProductConversion(params: {
  products: Product[];
  dailyDocs: StorefrontAnalyticsDailyDoc[];
  onlineOrders: OnlineOrder[];
  bounds: PeriodBounds;
}): MenuProductConversionSummary {
  const { products, dailyDocs, onlineOrders, bounds } = params;
  const docsInPeriod = filterDailyDocsByBounds(dailyDocs, bounds);
  const ordersInPeriod = filterValidOnlineOrdersByBounds(onlineOrders, bounds);

  const productById = new Map<string, Product>();
  products.forEach((p) => productById.set(p.id, p));

  type Acc = {
    productId: string;
    productName: string;
    sku: string;
    category: string;
    imageUrl?: string;
    salePrice: number;
    isOnlineActive: boolean;
    views: number;
    addToCart: number;
    qtyAdded: number;
    orderIds: Set<string>;
    qtySold: number;
    revenue: number;
  };

  const accById = new Map<string, Acc>();

  const ensureAcc = (pid: string, fallback?: { name?: string; sku?: string; unitPrice?: number }): Acc => {
    const existing = accById.get(pid);
    if (existing) return existing;

    const prod = productById.get(pid);
    const created: Acc = {
      productId: pid,
      productName: prod?.name || fallback?.name || 'Produto removido',
      sku: prod?.sku || fallback?.sku || '',
      category: prod?.category?.trim() || 'Sem categoria',
      imageUrl: prod?.imageUrl,
      salePrice: Number(prod?.salePrice ?? fallback?.unitPrice ?? 0),
      isOnlineActive: Boolean(prod && prod.active && prod.showOnline === true),
      views: 0,
      addToCart: 0,
      qtyAdded: 0,
      orderIds: new Set<string>(),
      qtySold: 0,
      revenue: 0,
    };
    accById.set(pid, created);
    return created;
  };

  // Seed all active online catalog products (including 0-view / 0-sale items)
  products.forEach((p) => {
    if (p.active && p.showOnline === true) {
      ensureAcc(p.id);
    }
  });

  // Merge daily telemetry
  docsInPeriod.forEach((doc) => {
    Object.entries(doc.products || {}).forEach(([pid, m]) => {
      if (!pid || (m.views === 0 && m.addToCart === 0 && m.qtyAdded === 0)) return;
      const entry = ensureAcc(pid);
      entry.views += m.views;
      entry.addToCart += m.addToCart;
      entry.qtyAdded += m.qtyAdded;
    });
  });

  // Merge real online orders
  ordersInPeriod.forEach((order) => {
    (order.items || []).forEach((item) => {
      if (!item.productId) return;
      const entry = ensureAcc(item.productId, {
        name: item.productName,
        sku: item.productSku,
        unitPrice: item.unitPrice,
      });
      entry.orderIds.add(order.id);
      entry.qtySold += Number(item.qty || 0);
      entry.revenue += Number(item.lineTotal || 0);
    });
  });

  const preliminary = Array.from(accById.values()).map((acc) => {
    const ordersCount = acc.orderIds.size;
    const addToCartRate = acc.views > 0 ? round2((acc.addToCart / acc.views) * 100) : null;
    const conversionRate = acc.views > 0 ? round2((ordersCount / acc.views) * 100) : null;
    return {
      productId: acc.productId,
      productName: acc.productName,
      sku: acc.sku,
      category: acc.category,
      imageUrl: acc.imageUrl,
      salePrice: round2(acc.salePrice),
      isOnlineActive: acc.isOnlineActive,
      views: acc.views,
      addToCart: acc.addToCart,
      qtyAdded: acc.qtyAdded,
      ordersCount,
      qtySold: round2(acc.qtySold),
      revenue: round2(acc.revenue),
      addToCartRate,
      conversionRate,
      directOrderOnly: ordersCount > 0 && acc.views === 0,
    };
  });

  const viewsWithActivity = preliminary.filter((r) => r.views > 0).map((r) => r.views);
  const conversionsWithActivity = preliminary
    .filter((r) => r.views > 0 && r.conversionRate !== null)
    .map((r) => r.conversionRate as number);

  const hasAnyViews = viewsWithActivity.length > 0;
  const medianViews = round2(calcMedian(viewsWithActivity));
  const medianConversion = round2(calcMedian(conversionsWithActivity));

  const revenuesWithSales = preliminary.filter((r) => r.revenue > 0).map((r) => r.revenue);
  const medianRevenue = calcMedian(revenuesWithSales);

  const countsByQuadrant: Record<MenuProductQuadrant, number> = {
    champion: 0,
    high_views_low_conversion: 0,
    promising: 0,
    low_result: 0,
  };

  const rows: MenuProductConversionRow[] = preliminary
    .map((item) => {
      let quadrant: MenuProductQuadrant;

      if (hasAnyViews) {
        const highViews = item.views >= Math.max(1, medianViews);
        const goodConversion =
          item.conversionRate !== null
            ? item.conversionRate >= Math.max(0.01, medianConversion) && item.ordersCount > 0
            : item.ordersCount > 0;

        if (highViews && goodConversion) {
          quadrant = 'champion';
        } else if (item.views >= Math.max(5, medianViews) && !goodConversion) {
          quadrant = 'high_views_low_conversion';
        } else if (!highViews && goodConversion) {
          quadrant = 'promising';
        } else {
          quadrant = 'low_result';
        }
      } else if (item.revenue > 0 && item.revenue >= medianRevenue) {
        // Fallback before telemetry starts accumulating views
        quadrant = 'champion';
      } else if (item.ordersCount > 0) {
        quadrant = 'promising';
      } else {
        quadrant = 'low_result';
      }

      countsByQuadrant[quadrant] += 1;
      return { ...item, quadrant };
    })
    .sort((a, b) => {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      if (b.views !== a.views) return b.views - a.views;
      return a.productName.localeCompare(b.productName, 'pt-BR');
    });

  const categories = Array.from(new Set(rows.map((r) => r.category))).sort((a, b) =>
    a.localeCompare(b, 'pt-BR')
  );

  const topSelling = rows
    .filter((r) => r.qtySold > 0)
    .sort((a, b) => {
      if (b.qtySold !== a.qtySold) return b.qtySold - a.qtySold;
      return b.revenue - a.revenue;
    })
    .slice(0, 10);

  const leastSelling = rows
    .filter((r) => r.isOnlineActive)
    .sort((a, b) => {
      if (a.qtySold !== b.qtySold) return a.qtySold - b.qtySold;
      if (a.views !== b.views) return a.views - b.views;
      return a.productName.localeCompare(b.productName, 'pt-BR');
    })
    .slice(0, 10);

  return {
    rows,
    countsByQuadrant,
    categories,
    medianViews,
    medianConversion,
    topSelling,
    leastSelling,
  };
}
