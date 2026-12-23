import type { Product } from 'src/api/firestore/products';
import type { OnlineOrder, ComplementGroup } from 'src/api/firestore/online-orders';
import type { StorefrontAnalyticsDailyDoc } from 'src/api/firestore/storefront-analytics';

import dayjs from 'dayjs';
import { useRef, useState, useEffect, useCallback } from 'react';

import { listProducts } from 'src/api/firestore/products';
import { getEnterprise } from 'src/api/firestore/platform';
import { listOnlineOrders } from 'src/api/firestore/online-orders';
import { listComplementGroups } from 'src/api/firestore/product-complements';
import { listStorefrontAnalyticsDaily } from 'src/api/firestore/storefront-analytics';

// ----------------------------------------------------------------------

export type MenuAnalyticsDataset = {
  products: Product[];
  complementGroups: ComplementGroup[];
  onlineOrders: OnlineOrder[];
  dailyDocs: StorefrontAnalyticsDailyDoc[];
  onlineStoreSlug: string | null;
};

const EMPTY_DATASET: MenuAnalyticsDataset = {
  products: [],
  complementGroups: [],
  onlineOrders: [],
  dailyDocs: [],
  onlineStoreSlug: null,
};

type CacheEntry = {
  data: MenuAnalyticsDataset;
  fetchedAt: number;
  fetchedAtIso: string;
};

const CACHE_TTL_MS = 2 * 60 * 1000;
const menuAnalyticsCache = new Map<string, CacheEntry>();

export function invalidateMenuAnalyticsCache(enterpriseId?: string): void {
  if (enterpriseId) {
    menuAnalyticsCache.delete(enterpriseId);
  } else {
    menuAnalyticsCache.clear();
  }
}

async function fetchMenuAnalyticsDataset(enterpriseId: string): Promise<MenuAnalyticsDataset> {
  // Fetch 70 days of daily telemetry so current (<=31d) + previous comparison period are always covered
  const startDate = dayjs().subtract(70, 'day').format('YYYY-MM-DD');

  const [products, complementGroups, onlineOrders, dailyDocs, enterprise] = await Promise.all([
    listProducts(enterpriseId),
    listComplementGroups(enterpriseId).catch(() => [] as ComplementGroup[]),
    listOnlineOrders(enterpriseId).catch(() => [] as OnlineOrder[]),
    listStorefrontAnalyticsDaily(enterpriseId, { startDate }).catch(
      () => [] as StorefrontAnalyticsDailyDoc[]
    ),
    getEnterprise(enterpriseId).catch(() => null),
  ]);

  return {
    products,
    complementGroups,
    onlineOrders,
    dailyDocs,
    onlineStoreSlug: enterprise?.onlineStore?.slug?.trim() || null,
  };
}

export function useMenuAnalyticsData(enterpriseId?: string) {
  const initialEntry = enterpriseId ? menuAnalyticsCache.get(enterpriseId) : undefined;

  const [data, setData] = useState<MenuAnalyticsDataset>(() => initialEntry?.data ?? EMPTY_DATASET);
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

      const cached = menuAnalyticsCache.get(enterpriseId);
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
        const fresh = await fetchMenuAnalyticsDataset(enterpriseId);
        const now = Date.now();
        const nowIso = new Date(now).toISOString();
        menuAnalyticsCache.set(enterpriseId, {
          data: fresh,
          fetchedAt: now,
          fetchedAtIso: nowIso,
        });
        if (mountedRef.current) {
          setData(fresh);
          setLastUpdatedAt(nowIso);
        }
      } catch (error) {
        console.error('Menu analytics load error:', error);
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
