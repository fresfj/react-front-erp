import type { Sale } from 'src/api/firestore/sales';
import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';
import type { ProcessingOrder } from 'src/api/firestore/processing-orders';

import { useRef, useState, useEffect, useCallback } from 'react';

import { listSales } from 'src/api/firestore/sales';
import { listBatches } from 'src/api/firestore/batches';
import { listProducts } from 'src/api/firestore/products';
import { listProcessingOrders } from 'src/api/firestore/processing-orders';

// ----------------------------------------------------------------------

export type ProductionDashboardDataset = {
  orders: ProcessingOrder[];
  sales: Sale[];
  batches: Batch[];
  products: Product[];
};

const EMPTY_DATASET: ProductionDashboardDataset = {
  orders: [],
  sales: [],
  batches: [],
  products: [],
};

type CacheEntry = {
  data: ProductionDashboardDataset;
  fetchedAt: number;
  fetchedAtIso: string;
};

const CACHE_TTL_MS = 2 * 60 * 1000;
const productionCache = new Map<string, CacheEntry>();

export function invalidateProductionDashboardCache(enterpriseId?: string): void {
  if (enterpriseId) {
    productionCache.delete(enterpriseId);
  } else {
    productionCache.clear();
  }
}

async function fetchProductionDataset(enterpriseId: string): Promise<ProductionDashboardDataset> {
  const [orders, sales, batches, products] = await Promise.all([
    listProcessingOrders(enterpriseId).catch(() => [] as ProcessingOrder[]),
    listSales(enterpriseId).catch(() => [] as Sale[]),
    listBatches(enterpriseId).catch(() => [] as Batch[]),
    listProducts(enterpriseId).catch(() => [] as Product[]),
  ]);

  return { orders, sales, batches, products };
}

export function useProductionDashboardData(enterpriseId?: string) {
  const initialEntry = enterpriseId ? productionCache.get(enterpriseId) : undefined;

  const [data, setData] = useState<ProductionDashboardDataset>(
    () => initialEntry?.data ?? EMPTY_DATASET
  );
  const [loading, setLoading] = useState<boolean>(() => Boolean(enterpriseId && !initialEntry));
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(
    () => initialEntry?.fetchedAtIso ?? null
  );

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(
    async (force: boolean) => {
      if (!enterpriseId) {
        setData(EMPTY_DATASET);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const cached = productionCache.get(enterpriseId);
      const isFresh = cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS;

      if (cached) {
        setData(cached.data);
        setLastUpdatedAt(cached.fetchedAtIso);
        setLoading(false);
        if (!force && isFresh) return;
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const fresh = await fetchProductionDataset(enterpriseId);
        const now = Date.now();
        const nowIso = new Date(now).toISOString();
        productionCache.set(enterpriseId, { data: fresh, fetchedAt: now, fetchedAtIso: nowIso });
        if (mountedRef.current) {
          setData(fresh);
          setLastUpdatedAt(nowIso);
        }
      } catch (error) {
        console.error('Production dashboard load error:', error);
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [enterpriseId]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const refresh = useCallback(() => load(true), [load]);

  return {
    data,
    loading,
    refreshing,
    lastUpdatedAt,
    refresh,
  };
}
