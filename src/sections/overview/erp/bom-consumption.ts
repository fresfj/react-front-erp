import type { Sale } from 'src/api/firestore/sales';
import type { Batch } from 'src/api/firestore/batches';
import type { PeriodBounds } from 'src/components/period-filter';
import type { ProcessingOrder } from 'src/api/firestore/processing-orders';
import type { Product, ProductType, ProductRecipeItem } from 'src/api/firestore/products';

import dayjs from 'dayjs';

import { isIsoInPeriodBounds } from 'src/components/period-filter';

// ----------------------------------------------------------------------

export type ConsumptionSourceFilter = 'all' | 'sales_bom' | 'processing';

export type IngredientStockoutStatus =
  | 'out_of_stock'
  | 'critical'
  | 'warning'
  | 'healthy'
  | 'no_consumption';

export type IngredientStockoutRow = {
  ingredientId: string;
  ingredientName: string;
  sku: string;
  unit: string;
  ingredientType: ProductType;
  currentStock: number;
  minStock: number;
  salesBomConsumed: number;
  processingConsumed: number;
  totalConsumed: number;
  avgDailyConsumption: number;
  daysOfCoverage: number | null; // null when avgDailyConsumption === 0 and currentStock > 0
  status: IngredientStockoutStatus;
  suggestedBuyQty: number;
  effectiveUnitCost: number;
  estimatedRestockCost: number;
};

export type DailyConsumptionColumn = {
  date: string; // YYYY-MM-DD
  label: string; // DD/MM
};

export type DailyConsumptionRow = {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  byDate: Record<string, number>;
  total: number;
};

export type IncompleteRecipeProductRow = {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  qtySold: number;
  revenue: number;
  revenueSharePercent: number;
};

export type BomConsumptionReport = {
  periodDays: number;
  targetDays: number;
  sourceFilter: ConsumptionSourceFilter;
  stockoutRows: IngredientStockoutRow[];
  countsByStatus: Record<IngredientStockoutStatus, number>;
  dailyColumns: DailyConsumptionColumn[];
  dailyRows: DailyConsumptionRow[];
  dailyTotalsByDate: Record<string, number>;
  incompleteRecipes: IncompleteRecipeProductRow[];
  summary: {
    outOfStockCount: number;
    criticalCount: number;
    warningCount: number;
    alertCount: number;
    totalRestockCost: number;
    soldProductsCount: number;
    soldProductsWithRecipeCount: number;
    recipeProductsCoveragePercent: number | null;
    soldRevenueTotal: number;
    soldRevenueWithRecipe: number;
    recipeRevenueCoveragePercent: number | null;
  };
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function getBrazilDateKey(iso: string): string {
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

function resolveEffectiveRecipe(
  product: Product | undefined,
  productById: Map<string, Product>
): ProductRecipeItem[] {
  if (!product) return [];
  if (product.recipeItems && product.recipeItems.length > 0) {
    return product.recipeItems;
  }
  if (product.isCombo && product.comboItems && product.comboItems.length > 0) {
    const inherited: ProductRecipeItem[] = [];
    product.comboItems.forEach((ci) => {
      const child = productById.get(ci.productId);
      if (child?.recipeItems && child.recipeItems.length > 0) {
        child.recipeItems.forEach((ri) => {
          inherited.push({
            ...ri,
            qtyPerUnit: ri.qtyPerUnit * ci.qty,
          });
        });
      }
    });
    return inherited;
  }
  return [];
}

function resolvePeriodDays(bounds: PeriodBounds, observedDates: string[]): number {
  if (bounds.start && bounds.end) {
    const diff = bounds.end.startOf('day').diff(bounds.start.startOf('day'), 'day') + 1;
    return Math.max(1, diff);
  }
  if (observedDates.length >= 2) {
    const sorted = [...observedDates].sort();
    const diff = dayjs(sorted[sorted.length - 1]).diff(dayjs(sorted[0]), 'day') + 1;
    return Math.max(1, diff);
  }
  return 1;
}

// ----------------------------------------------------------------------

export function computeBomConsumptionAndStockout(params: {
  products: Product[];
  sales: Sale[];
  processingOrders: ProcessingOrder[];
  batches: Batch[];
  bounds: PeriodBounds;
  sourceFilter?: ConsumptionSourceFilter;
  targetDays?: number;
}): BomConsumptionReport {
  const {
    products,
    sales,
    processingOrders,
    batches,
    bounds,
    sourceFilter = 'all',
    targetDays = 14,
  } = params;

  const safeTargetDays = Math.max(1, Math.min(90, Math.round(targetDays)));

  const productById = new Map<string, Product>();
  products.forEach((p) => productById.set(p.id, p));

  // 1) Stock & weighted average cost from active batches
  const stockByProductId = new Map<string, { qty: number; weightedCostSum: number }>();
  batches.forEach((b) => {
    if (!b.active || b.remainingQty <= 0) return;
    const cur = stockByProductId.get(b.productId) || { qty: 0, weightedCostSum: 0 };
    cur.qty += Number(b.remainingQty || 0);
    cur.weightedCostSum += Number(b.remainingQty || 0) * Math.max(0, Number(b.unitCost || 0));
    stockByProductId.set(b.productId, cur);
  });

  // 2) Consumption accumulators
  type ConsumptionAcc = {
    ingredientId: string;
    ingredientName: string;
    sku: string;
    unit: string;
    ingredientType: ProductType;
    salesBomConsumed: number;
    processingConsumed: number;
    salesByDate: Record<string, number>;
    processingByDate: Record<string, number>;
  };

  const accById = new Map<string, ConsumptionAcc>();

  const ensureIngredient = (
    id: string,
    fallback?: { name?: string; sku?: string; unit?: string; type?: ProductType }
  ): ConsumptionAcc => {
    const existing = accById.get(id);
    if (existing) return existing;

    const prod = productById.get(id);
    const created: ConsumptionAcc = {
      ingredientId: id,
      ingredientName: prod?.name || fallback?.name || 'Insumo',
      sku: prod?.sku || fallback?.sku || '',
      unit: prod?.unit || fallback?.unit || 'un',
      ingredientType: prod?.type || fallback?.type || 'raw',
      salesBomConsumed: 0,
      processingConsumed: 0,
      salesByDate: {},
      processingByDate: {},
    };
    accById.set(id, created);
    return created;
  };

  // Seed all active raw ingredients + any product referenced in any active product's recipe
  products.forEach((p) => {
    if (p.active && p.type === 'raw') {
      ensureIngredient(p.id);
    }
    if (p.active && p.recipeItems && p.recipeItems.length > 0) {
      p.recipeItems.forEach((ri) => {
        ensureIngredient(ri.ingredientId, {
          name: ri.ingredientName,
          sku: ri.ingredientSku,
          unit: ri.unit,
          type: ri.ingredientType,
        });
      });
    }
  });

  const observedDatesSet = new Set<string>();

  // 3) Process completed sales in bounds (BOM consumption + recipe coverage)
  const completedSales = sales.filter(
    (s) => s.status === 'completed' && isIsoInPeriodBounds(s.createdAt, bounds)
  );

  type SoldProdAcc = {
    productId: string;
    productName: string;
    sku: string;
    category: string;
    qtySold: number;
    revenue: number;
    hasRecipe: boolean;
  };
  const soldProductMap = new Map<string, SoldProdAcc>();

  completedSales.forEach((sale) => {
    const dateKey = getBrazilDateKey(sale.createdAt);
    observedDatesSet.add(dateKey);

    (sale.items || []).forEach((item) => {
      if (!item.productId) return;
      const qty = Number(item.qty || 0);
      const rev = Number(item.lineTotal || 0);
      const prod = productById.get(item.productId);
      const recipe = resolveEffectiveRecipe(prod, productById);
      const hasRecipe = recipe.length > 0;

      const existingSold = soldProductMap.get(item.productId) || {
        productId: item.productId,
        productName: prod?.name || item.productName || 'Produto',
        sku: prod?.sku || item.productSku || '',
        category: prod?.category?.trim() || 'Sem categoria',
        qtySold: 0,
        revenue: 0,
        hasRecipe,
      };
      existingSold.qtySold += qty;
      existingSold.revenue += rev;
      soldProductMap.set(item.productId, existingSold);

      if (hasRecipe && qty > 0) {
        recipe.forEach((ri) => {
          const consumed = qty * ri.qtyPerUnit;
          if (consumed <= 0) return;
          const acc = ensureIngredient(ri.ingredientId, {
            name: ri.ingredientName,
            sku: ri.ingredientSku,
            unit: ri.unit,
            type: ri.ingredientType,
          });
          acc.salesBomConsumed += consumed;
          acc.salesByDate[dateKey] = (acc.salesByDate[dateKey] || 0) + consumed;
        });
      }
    });
  });

  // 4) Process completed processingOrders in bounds
  const completedProcessing = processingOrders.filter(
    (o) => o.status === 'completed' && isIsoInPeriodBounds(o.createdAt, bounds)
  );

  completedProcessing.forEach((order) => {
    if (!order.rawProductId || !(order.rawQtyUsed > 0)) return;
    const dateKey = getBrazilDateKey(order.createdAt);
    observedDatesSet.add(dateKey);

    const acc = ensureIngredient(order.rawProductId, {
      name: order.rawProductName,
      sku: order.rawProductSku,
      unit: order.rawUnit,
      type: 'raw',
    });
    acc.processingConsumed += Number(order.rawQtyUsed || 0);
    acc.processingByDate[dateKey] =
      (acc.processingByDate[dateKey] || 0) + Number(order.rawQtyUsed || 0);
  });

  // 5) Build date columns
  const observedDates = Array.from(observedDatesSet).sort();
  const periodDays = resolvePeriodDays(bounds, observedDates);

  const dateKeys: string[] = [];
  if (bounds.start && bounds.end) {
    let cursor = bounds.start.startOf('day');
    const last = bounds.end.startOf('day');
    let guard = 0;
    while ((cursor.isBefore(last) || cursor.isSame(last, 'day')) && guard < 35) {
      dateKeys.push(cursor.format('YYYY-MM-DD'));
      cursor = cursor.add(1, 'day');
      guard += 1;
    }
  } else {
    dateKeys.push(...observedDates.slice(-31));
  }

  const dailyColumns: DailyConsumptionColumn[] = dateKeys.map((date) => ({
    date,
    label: dayjs(date).format('DD/MM'),
  }));

  // 6) Build stockout rows & daily matrix
  const countsByStatus: Record<IngredientStockoutStatus, number> = {
    out_of_stock: 0,
    critical: 0,
    warning: 0,
    healthy: 0,
    no_consumption: 0,
  };

  const dailyTotalsByDate: Record<string, number> = {};
  dateKeys.forEach((dk) => {
    dailyTotalsByDate[dk] = 0;
  });

  const dailyRows: DailyConsumptionRow[] = [];
  let totalRestockCost = 0;

  const statusPriority: Record<IngredientStockoutStatus, number> = {
    out_of_stock: 0,
    critical: 1,
    warning: 2,
    healthy: 3,
    no_consumption: 4,
  };

  const stockoutRows: IngredientStockoutRow[] = Array.from(accById.values())
    .map((acc) => {
      const prod = productById.get(acc.ingredientId);
      const stockInfo = stockByProductId.get(acc.ingredientId);
      const currentStock = round3(stockInfo?.qty ?? 0);
      const minStock = round3(Number(prod?.minStock ?? 0));

      const totalConsumedRaw =
        sourceFilter === 'sales_bom'
          ? acc.salesBomConsumed
          : sourceFilter === 'processing'
            ? acc.processingConsumed
            : acc.salesBomConsumed + acc.processingConsumed;

      const totalConsumed = round3(totalConsumedRaw);
      const avgDailyConsumption = round3(totalConsumedRaw / periodDays);

      let daysOfCoverage: number | null;
      let status: IngredientStockoutStatus;

      if (currentStock <= 0 && (totalConsumed > 0 || minStock > 0 || acc.ingredientType === 'raw')) {
        daysOfCoverage = 0;
        status = 'out_of_stock';
      } else if (avgDailyConsumption <= 0) {
        daysOfCoverage = null;
        status = 'no_consumption';
      } else {
        daysOfCoverage = round2(currentStock / avgDailyConsumption);
        if (daysOfCoverage <= 3) {
          status = 'critical';
        } else if (daysOfCoverage <= 7) {
          status = 'warning';
        } else {
          status = 'healthy';
        }
      }

      countsByStatus[status] += 1;

      const targetNeed = Math.max(avgDailyConsumption * safeTargetDays, minStock);
      const rawSuggested = Math.max(0, targetNeed - currentStock);
      const suggestedBuyQty = rawSuggested > 0 ? Math.ceil(rawSuggested * 100) / 100 : 0;

      const batchAvgCost =
        stockInfo && stockInfo.qty > 0 && stockInfo.weightedCostSum > 0
          ? stockInfo.weightedCostSum / stockInfo.qty
          : 0;
      const effectiveUnitCost = round2(
        batchAvgCost > 0 ? batchAvgCost : Number(prod?.costPrice ?? 0)
      );
      const estimatedRestockCost = round2(suggestedBuyQty * effectiveUnitCost);
      totalRestockCost += estimatedRestockCost;

      if (totalConsumed > 0) {
        const byDate: Record<string, number> = {};
        dateKeys.forEach((dk) => {
          const val =
            sourceFilter === 'sales_bom'
              ? acc.salesByDate[dk] || 0
              : sourceFilter === 'processing'
                ? acc.processingByDate[dk] || 0
                : (acc.salesByDate[dk] || 0) + (acc.processingByDate[dk] || 0);
          const rounded = round3(val);
          byDate[dk] = rounded;
          dailyTotalsByDate[dk] = round3((dailyTotalsByDate[dk] || 0) + rounded);
        });

        dailyRows.push({
          ingredientId: acc.ingredientId,
          ingredientName: acc.ingredientName,
          unit: acc.unit,
          byDate,
          total: totalConsumed,
        });
      }

      return {
        ingredientId: acc.ingredientId,
        ingredientName: acc.ingredientName,
        sku: acc.sku,
        unit: acc.unit,
        ingredientType: acc.ingredientType,
        currentStock,
        minStock,
        salesBomConsumed: round3(acc.salesBomConsumed),
        processingConsumed: round3(acc.processingConsumed),
        totalConsumed,
        avgDailyConsumption,
        daysOfCoverage,
        status,
        suggestedBuyQty,
        effectiveUnitCost,
        estimatedRestockCost,
      };
    })
    .sort((a, b) => {
      if (statusPriority[a.status] !== statusPriority[b.status]) {
        return statusPriority[a.status] - statusPriority[b.status];
      }
      if (a.daysOfCoverage !== null && b.daysOfCoverage !== null && a.daysOfCoverage !== b.daysOfCoverage) {
        return a.daysOfCoverage - b.daysOfCoverage;
      }
      if (b.totalConsumed !== a.totalConsumed) {
        return b.totalConsumed - a.totalConsumed;
      }
      return a.ingredientName.localeCompare(b.ingredientName, 'pt-BR');
    });

  dailyRows.sort((a, b) => b.total - a.total);

  // 7) Incomplete recipes & coverage metrics
  const soldList = Array.from(soldProductMap.values());
  const soldProductsCount = soldList.length;
  const soldProductsWithRecipeCount = soldList.filter((p) => p.hasRecipe).length;
  const soldRevenueTotal = round2(soldList.reduce((sum, p) => sum + p.revenue, 0));
  const soldRevenueWithRecipe = round2(
    soldList.filter((p) => p.hasRecipe).reduce((sum, p) => sum + p.revenue, 0)
  );

  const incompleteRecipes: IncompleteRecipeProductRow[] = soldList
    .filter((p) => !p.hasRecipe)
    .map((p) => ({
      productId: p.productId,
      productName: p.productName,
      sku: p.sku,
      category: p.category,
      qtySold: round2(p.qtySold),
      revenue: round2(p.revenue),
      revenueSharePercent:
        soldRevenueTotal > 0 ? round2((p.revenue / soldRevenueTotal) * 100) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const outOfStockCount = countsByStatus.out_of_stock;
  const criticalCount = countsByStatus.critical;
  const warningCount = countsByStatus.warning;

  return {
    periodDays,
    targetDays: safeTargetDays,
    sourceFilter,
    stockoutRows,
    countsByStatus,
    dailyColumns,
    dailyRows,
    dailyTotalsByDate,
    incompleteRecipes,
    summary: {
      outOfStockCount,
      criticalCount,
      warningCount,
      alertCount: outOfStockCount + criticalCount + warningCount,
      totalRestockCost: round2(totalRestockCost),
      soldProductsCount,
      soldProductsWithRecipeCount,
      recipeProductsCoveragePercent:
        soldProductsCount > 0
          ? round2((soldProductsWithRecipeCount / soldProductsCount) * 100)
          : null,
      soldRevenueTotal,
      soldRevenueWithRecipe,
      recipeRevenueCoveragePercent:
        soldRevenueTotal > 0 ? round2((soldRevenueWithRecipe / soldRevenueTotal) * 100) : null,
    },
  };
}
