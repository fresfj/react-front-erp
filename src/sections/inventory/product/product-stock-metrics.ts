import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';

export type StockVolumeByUnit = {
  unit: string;
  qty: number;
};

export type ProductStockMetrics = {
  catalogCount: number;
  merchandiseValue: number;
  volumeByUnit: StockVolumeByUnit[];
  skusWithStock: number;
};

const UNIT_ORDER = ['un', 'kg', 'L'];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeUnit(unit: string): string {
  const trimmed = unit.trim();
  return trimmed || 'un';
}

function compareUnits(a: string, b: string): number {
  const aIndex = UNIT_ORDER.indexOf(a);
  const bIndex = UNIT_ORDER.indexOf(b);
  if (aIndex >= 0 && bIndex >= 0) return aIndex - bIndex;
  if (aIndex >= 0) return -1;
  if (bIndex >= 0) return 1;
  return a.localeCompare(b);
}

export function computeProductStockMetrics(
  products: Product[],
  batches: Batch[]
): ProductStockMetrics {
  const qtyByProduct = new Map<string, number>();
  const qtyByUnit = new Map<string, number>();
  let merchandiseValue = 0;

  batches.forEach((batch) => {
    if (!batch.active || batch.remainingQty <= 0) return;

    const qty = Number(batch.remainingQty) || 0;
    const unitCost = Number(batch.unitCost) || 0;
    merchandiseValue += qty * unitCost;

    qtyByProduct.set(batch.productId, (qtyByProduct.get(batch.productId) ?? 0) + qty);

    const unit = normalizeUnit(batch.unit);
    qtyByUnit.set(unit, (qtyByUnit.get(unit) ?? 0) + qty);
  });

  const volumeByUnit = Array.from(qtyByUnit.entries())
    .map(([unit, qty]) => ({ unit, qty: round2(qty) }))
    .sort((a, b) => compareUnits(a.unit, b.unit));

  const skusWithStock = Array.from(qtyByProduct.values()).filter((qty) => qty > 0).length;

  return {
    catalogCount: products.length,
    merchandiseValue: round2(merchandiseValue),
    volumeByUnit,
    skusWithStock,
  };
}

export function formatStockVolume(volumeByUnit: StockVolumeByUnit[]): string {
  if (!volumeByUnit.length) return '0';
  return volumeByUnit.map((item) => `${item.qty} ${item.unit}`).join(' · ');
}