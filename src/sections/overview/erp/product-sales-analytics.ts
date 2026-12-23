import type { Sale } from 'src/api/firestore/sales';
import type { Product } from 'src/api/firestore/products';
import type { PeriodBounds } from 'src/components/period-filter';

import { isIsoInPeriodBounds } from 'src/components/period-filter';

// ----------------------------------------------------------------------

export type ProductPerformanceGroup = 'champion' | 'promising' | 'low_result';

export type ProductSalesPerformanceRow = {
  productId: string;
  productName: string;
  productSku: string;
  unit: string;
  menuPrice: number | null;
  qtySold: number;
  revenue: number;
  revenueSharePercent: number;
  cumulativeSharePercent: number;
  cost: number;
  grossProfit: number;
  marginPercent: number;
  ordersCount: number;
  group: ProductPerformanceGroup;
};

export type ProductGroupTotals = {
  count: number;
  revenue: number;
  sharePercent: number;
};

export type ProductSalesPerformanceSummary = {
  totalRevenue: number;
  totalQty: number;
  rows: ProductSalesPerformanceRow[];
  byGroup: Record<ProductPerformanceGroup, ProductGroupTotals>;
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeProductSalesPerformance(params: {
  sales: Sale[];
  products: Product[];
  bounds: PeriodBounds;
}): ProductSalesPerformanceSummary {
  const productById = new Map<string, Product>();
  params.products.forEach((p) => {
    productById.set(p.id, p);
  });

  type Acc = {
    productId: string;
    productName: string;
    productSku: string;
    unit: string;
    qtySold: number;
    revenue: number;
    cost: number;
    ordersCount: number;
  };

  const map = new Map<string, Acc>();

  params.sales.forEach((sale) => {
    if (sale.status !== 'completed' || !isIsoInPeriodBounds(sale.createdAt, params.bounds)) {
      return;
    }

    const seen = new Set<string>();
    (sale.items || []).forEach((item) => {
      const key = item.productId || item.productSku || item.productName;
      if (!key) return;
      const qty = Number(item.qty) || 0;
      const rev = Number(item.lineTotal) || qty * (Number(item.unitPrice) || 0);
      const cost = qty * (Number(item.unitCost) || 0);

      const cur = map.get(key) ?? {
        productId: item.productId,
        productName: item.productName,
        productSku: item.productSku,
        unit: item.unit || 'un',
        qtySold: 0,
        revenue: 0,
        cost: 0,
        ordersCount: 0,
      };

      cur.qtySold += qty;
      cur.revenue += rev;
      cur.cost += cost;

      if (!seen.has(key)) {
        cur.ordersCount += 1;
        seen.add(key);
      }

      map.set(key, cur);
    });
  });

  const sorted = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  const totalRevenue = round2(sorted.reduce((sum, r) => sum + r.revenue, 0));
  const totalQty = round2(sorted.reduce((sum, r) => sum + r.qtySold, 0));

  const byGroup: Record<ProductPerformanceGroup, ProductGroupTotals> = {
    champion: { count: 0, revenue: 0, sharePercent: 0 },
    promising: { count: 0, revenue: 0, sharePercent: 0 },
    low_result: { count: 0, revenue: 0, sharePercent: 0 },
  };

  let runningRevenue = 0;

  const rows: ProductSalesPerformanceRow[] = sorted.map((item) => {
    const rev = round2(item.revenue);
    const cost = round2(item.cost);
    const grossProfit = round2(rev - cost);
    const prevCumulativePct = totalRevenue > 0 ? (runningRevenue / totalRevenue) * 100 : 100;
    runningRevenue += rev;
    const cumulativeSharePercent = totalRevenue > 0 ? round2((runningRevenue / totalRevenue) * 100) : 0;
    const revenueSharePercent = totalRevenue > 0 ? round2((rev / totalRevenue) * 100) : 0;

    let group: ProductPerformanceGroup = 'low_result';
    if (rev > 0) {
      if (prevCumulativePct < 50) {
        group = 'champion';
      } else if (prevCumulativePct < 85) {
        group = 'promising';
      }
    }

    const catalogProduct = item.productId ? productById.get(item.productId) : undefined;
    const fallbackUnitPrice = item.qtySold > 0 ? round2(rev / item.qtySold) : null;
    const menuPrice =
      typeof catalogProduct?.salePrice === 'number'
        ? catalogProduct.salePrice
        : fallbackUnitPrice;

    byGroup[group].count += 1;
    byGroup[group].revenue = round2(byGroup[group].revenue + rev);

    return {
      productId: item.productId,
      productName: item.productName,
      productSku: item.productSku,
      unit: item.unit,
      menuPrice,
      qtySold: round2(item.qtySold),
      revenue: rev,
      revenueSharePercent,
      cumulativeSharePercent,
      cost,
      grossProfit,
      marginPercent: rev > 0 ? round2((grossProfit / rev) * 100) : 0,
      ordersCount: item.ordersCount,
      group,
    };
  });

  (['champion', 'promising', 'low_result'] as ProductPerformanceGroup[]).forEach((g) => {
    byGroup[g].sharePercent =
      totalRevenue > 0 ? round2((byGroup[g].revenue / totalRevenue) * 100) : 0;
  });

  return {
    totalRevenue,
    totalQty,
    rows,
    byGroup,
  };
}
