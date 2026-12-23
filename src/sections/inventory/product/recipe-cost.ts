import type { Product, ProductRecipeItem } from 'src/api/firestore/products';

// ----------------------------------------------------------------------

export type RecipeCostLine = {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  qtyPerUnit: number;
  unitCost: number;
  lineCost: number;
  hasUnitCost: boolean;
};

export type RecipeTheoreticalCostSummary = {
  lines: RecipeCostLine[];
  totalCost: number;
  missingCostCount: number;
};

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function sanitizeRecipeItems(
  items: ProductRecipeItem[],
  selfProductId?: string
): ProductRecipeItem[] {
  const byIngredient = new Map<string, ProductRecipeItem>();

  items.forEach((raw) => {
    const id = String(raw.ingredientId || '').trim();
    const qty = Number(raw.qtyPerUnit);
    if (!id || id === selfProductId || !Number.isFinite(qty) || qty <= 0) return;

    const existing = byIngredient.get(id);
    if (existing) {
      existing.qtyPerUnit = round4(existing.qtyPerUnit + qty);
    } else {
      byIngredient.set(id, {
        ingredientId: id,
        ingredientName: String(raw.ingredientName || '').trim(),
        ...(raw.ingredientSku ? { ingredientSku: raw.ingredientSku } : {}),
        ...(raw.ingredientType ? { ingredientType: raw.ingredientType } : {}),
        unit: String(raw.unit || 'un').trim() || 'un',
        qtyPerUnit: round4(qty),
      });
    }
  });

  return Array.from(byIngredient.values());
}

export function calculateRecipeTheoreticalCost(
  recipeItems: ProductRecipeItem[],
  productsById: Map<string, Pick<Product, 'id' | 'costPrice' | 'unit' | 'name'>>
): RecipeTheoreticalCostSummary {
  let totalCost = 0;
  let missingCostCount = 0;

  const lines: RecipeCostLine[] = recipeItems.map((item) => {
    const prod = productsById.get(item.ingredientId);
    const rawUnitCost = prod?.costPrice;
    const hasUnitCost = typeof rawUnitCost === 'number' && Number.isFinite(rawUnitCost) && rawUnitCost > 0;
    const unitCost = hasUnitCost ? rawUnitCost : 0;
    if (!hasUnitCost) {
      missingCostCount += 1;
    }
    const lineCost = round2(unitCost * item.qtyPerUnit);
    totalCost += unitCost * item.qtyPerUnit;

    return {
      ingredientId: item.ingredientId,
      ingredientName: prod?.name || item.ingredientName,
      unit: prod?.unit || item.unit,
      qtyPerUnit: item.qtyPerUnit,
      unitCost: round2(unitCost),
      lineCost,
      hasUnitCost,
    };
  });

  return {
    lines,
    totalCost: round2(totalCost),
    missingCostCount,
  };
}
