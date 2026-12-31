import type { WaiterProduct } from '@/api/products';

// ----------------------------------------------------------------------

export function tableMenuProducts(rows: WaiterProduct[]): WaiterProduct[] {
  return rows.filter((p) => p.active !== false && (p.type ?? 'finished') === 'finished');
}

export type ProductsLoadState = 'loading' | 'ready' | 'error';

export function productsLoadStateAfterFetch(result: { ok: boolean }): ProductsLoadState {
  return result.ok ? 'ready' : 'error';
}

export function canSelectLiveMenuProducts(state: ProductsLoadState): boolean {
  return state === 'ready';
}

/** Close uses the live listActiveProducts rows, not the finished-only menu filter. */
export function productsForTableClose<T>(liveProducts: T[]): T[] {
  return liveProducts;
}

export function shouldApplyCachedList(liveSettled: boolean): boolean {
  return !liveSettled;
}

export function productsAfterCacheRace<T>(input: {
  liveSettled: boolean;
  current: T[];
  cached: T[] | null | undefined;
}): T[] {
  if (!shouldApplyCachedList(input.liveSettled)) return input.current;
  if (input.cached) return input.cached;
  return input.current;
}

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export const TABLE_WRITE_ERROR_KEYS = {
  noNetwork: 'tables.error.noNetwork' as const,
  generic: 'tables.error.generic' as const,
  cashClosed: 'tables.error.cashClosed' as const,
};
