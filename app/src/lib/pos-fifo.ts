/**
 * app/src/lib/pos-fifo.ts
 *
 * FIFO batch picker for the PDV (waiter / kiosk) app.
 * Pure logic — no Firebase imports so the function is vitest-friendly.
 */

// ----------------------------------------------------------------------

/** Minimal batch shape required by pickFifoBatch. */
export type PosBatch = {
  id: string;
  productId: string;
  remainingQty: number;
  active: boolean;
  /** ISO date string — used for FIFO ordering (oldest first). */
  createdAt: string;
  lotCode?: string;
  unitCost?: number;
};

// ----------------------------------------------------------------------

/**
 * Picks the oldest active batch that still has stock (FIFO).
 * Mirrors the logic in src/sections/pos/pos-calculator.ts `pickFifoBatch`.
 *
 * Returns `null` when no eligible batch exists for the given productId
 * (all batches exhausted or no batches for that product).
 */
export function pickFifoBatch(batches: PosBatch[], productId: string): PosBatch | null {
  const candidates = batches
    .filter((b) => b.active && b.productId === productId && b.remainingQty > 0)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return candidates[0] ?? null;
}

// ----------------------------------------------------------------------

/**
 * Generates a sale code in the format `PDV-YYYYMMDD-XXXX`.
 * Uses UTC date to stay consistent across timezones.
 */
export function generatePosSaleCode(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const suffix = Math.random().toString(36).substring(2, 6).toUpperCase().padEnd(4, '0');
  return `PDV-${y}${m}${d}-${suffix}`;
}
