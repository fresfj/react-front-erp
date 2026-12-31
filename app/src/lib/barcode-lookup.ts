/**
 * app/src/lib/barcode-lookup.ts
 *
 * Barcode / SKU lookup and scan-repeat gate for the PDV screen.
 * Pure functions — no Firebase or React-Native imports; vitest-friendly.
 */

// ----------------------------------------------------------------------

/** Minimum product shape required for barcode lookup. WaiterProduct satisfies this. */
export type BarcodeLookupProduct = {
  id: string;
  sku: string;
  ean?: string | null;
};

// ----------------------------------------------------------------------

/** Milliseconds a code must remain absent or time-out before the same scan is accepted again. */
export const SCAN_REPEAT_MS = 1500;

// ----------------------------------------------------------------------

export type ScanState = {
  /** Last accepted barcode code, or null if none yet. */
  lastCode: string | null;
  /** Timestamp (ms) when the last code was accepted. */
  lastAcceptedAt: number;
  /** Whether the last code is currently present in the camera lens. */
  present: boolean;
};

export type ScanResult = {
  accept: boolean;
  next: ScanState;
};

// ----------------------------------------------------------------------

/**
 * Find a product by its EAN barcode or SKU.
 * Comparison is case-insensitive and trims whitespace.
 */
export function findProductByBarcode<T extends BarcodeLookupProduct>(
  products: T[],
  barcode: string
): T | undefined {
  const normalized = barcode.trim().toLowerCase();
  return products.find(
    (p) =>
      (p.ean != null && p.ean.toLowerCase() === normalized) ||
      p.sku.toLowerCase() === normalized
  );
}

// ----------------------------------------------------------------------

/**
 * Decides whether a newly scanned code should be accepted.
 *
 * Rules (in priority order):
 *  1. Different code from last accepted → always accept.
 *  2. Same code but `present` was false (code left the lens) → accept.
 *  3. Same code, still present, elapsed >= SCAN_REPEAT_MS → accept.
 *  4. Otherwise → reject (too soon, same code, still in frame).
 */
export function shouldAcceptScan(state: ScanState, code: string, nowMs: number): ScanResult {
  // Rule 1: different code or first scan ever.
  if (state.lastCode === null || state.lastCode !== code) {
    return {
      accept: true,
      next: { lastCode: code, lastAcceptedAt: nowMs, present: true },
    };
  }

  // Rules 2 & 3: same code — check absence-from-lens or elapsed time.
  if (!state.present || nowMs - state.lastAcceptedAt >= SCAN_REPEAT_MS) {
    return {
      accept: true,
      next: { lastCode: code, lastAcceptedAt: nowMs, present: true },
    };
  }

  // Rule 4: reject — same code, still present, too soon.
  return {
    accept: false,
    next: { ...state, present: true },
  };
}
