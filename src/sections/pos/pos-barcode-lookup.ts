import type { Product } from 'src/api/firestore/products';

export const SCAN_REPEAT_MS = 1500;

export type ScanGate = {
  lastCode: string | null;
  lastAcceptedAt: number;
  present: boolean;
};

export function createScanGate(): ScanGate {
  return { lastCode: null, lastAcceptedAt: 0, present: false };
}

export function normalizeBarcode(raw: string): string {
  return raw.trim();
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

export function findProductByBarcode(products: Product[], raw: string): Product | null {
  const code = normalizeBarcode(raw);
  if (!code) return null;

  const codeDigits = digitsOnly(code);
  const codeLower = code.toLowerCase();

  return (
    products.find((product) => {
      if (!product.active) return false;
      if (product.sku.trim().toLowerCase() === codeLower) return true;
      if (!product.ean) return false;
      const ean = product.ean.trim();
      if (ean.toLowerCase() === codeLower) return true;
      return Boolean(codeDigits) && digitsOnly(ean) === codeDigits;
    }) ?? null
  );
}

export function markScanAbsent(gate: ScanGate): ScanGate {
  return { ...gate, present: false };
}

export function shouldAcceptScan(
  gate: ScanGate,
  code: string,
  now: number
): { accept: boolean; next: ScanGate } {
  const normalized = normalizeBarcode(code);
  if (!normalized) {
    return { accept: false, next: gate };
  }

  const sameContinuous =
    gate.present &&
    gate.lastCode === normalized &&
    now - gate.lastAcceptedAt < SCAN_REPEAT_MS;

  if (sameContinuous) {
    return { accept: false, next: { ...gate, present: true } };
  }

  return {
    accept: true,
    next: { lastCode: normalized, lastAcceptedAt: now, present: true },
  };
}