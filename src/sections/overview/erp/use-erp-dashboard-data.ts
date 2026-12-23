import type { Sale } from 'src/api/firestore/sales';
import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';
import type { Payable } from 'src/api/firestore/payables';
import type { Customer } from 'src/api/firestore/customers';
import type { Receivable } from 'src/api/firestore/receivables';
import type { CashSession } from 'src/api/firestore/cash-sessions';
import type { OnlineOrder } from 'src/api/firestore/online-orders';
import type { ProcessingOrder } from 'src/api/firestore/processing-orders';

import { useRef, useState, useEffect, useCallback } from 'react';

import { listSales } from 'src/api/firestore/sales';
import { listBatches } from 'src/api/firestore/batches';
import { listPayables } from 'src/api/firestore/payables';
import { listProducts } from 'src/api/firestore/products';
import { getEnterprise } from 'src/api/firestore/platform';
import { listCustomers } from 'src/api/firestore/customers';
import { listReceivables } from 'src/api/firestore/receivables';
import { listCashSessions } from 'src/api/firestore/cash-sessions';
import { listOnlineOrders } from 'src/api/firestore/online-orders';
import { listProcessingOrders } from 'src/api/firestore/processing-orders';

// ----------------------------------------------------------------------

export type ErpDashboardDataset = {
  sales: Sale[];
  products: Product[];
  payables: Payable[];
  receivables: Receivable[];
  customers: Customer[];
  batches: Batch[];
  cashSessions: CashSession[];
  processingOrders: ProcessingOrder[];
  onlineOrders: OnlineOrder[];
  onlineStoreSlug: string | null;
};

const EMPTY_DATASET: ErpDashboardDataset = {
  sales: [],
  products: [],
  payables: [],
  receivables: [],
  customers: [],
  batches: [],
  cashSessions: [],
  processingOrders: [],
  onlineOrders: [],
  onlineStoreSlug: null,
};

type CacheEntry = {
  data: ErpDashboardDataset;
  fetchedAt: number;
  fetchedAtIso: string;
};

const CACHE_TTL_MS = 2 * 60 * 1000;
const dashboardCache = new Map<string, CacheEntry>();

export function invalidateErpDashboardCache(enterpriseId?: string): void {
  if (enterpriseId) {
    dashboardCache.delete(enterpriseId);
  } else {
    dashboardCache.clear();
  }
}

async function fetchDashboardDataset(enterpriseId: string): Promise<ErpDashboardDataset> {
  const [
    sales,
    products,
    payables,
    receivables,
    customers,
    batches,
    cashSessions,
    processingOrders,
    onlineOrders,
    enterprise,
  ] = await Promise.all([
    listSales(enterpriseId),
    listProducts(enterpriseId),
    listPayables(enterpriseId),
    listReceivables(enterpriseId),
    listCustomers(enterpriseId),
    listBatches(enterpriseId),
    listCashSessions(enterpriseId),
    listProcessingOrders(enterpriseId),
    listOnlineOrders(enterpriseId),
    getEnterprise(enterpriseId).catch(() => null),
  ]);

  return {
    sales,
    products,
    payables,
    receivables,
    customers,
    batches,
    cashSessions,
    processingOrders,
    onlineOrders,
    onlineStoreSlug: enterprise?.onlineStore?.slug?.trim() || null,
  };
}

export function useErpDashboardData(enterpriseId?: string) {
  const initialEntry = enterpriseId ? dashboardCache.get(enterpriseId) : undefined;

  const [data, setData] = useState<ErpDashboardDataset>(() => initialEntry?.data ?? EMPTY_DATASET);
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

      const cached = dashboardCache.get(enterpriseId);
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
        const fresh = await fetchDashboardDataset(enterpriseId);
        const now = Date.now();
        const nowIso = new Date(now).toISOString();
        dashboardCache.set(enterpriseId, { data: fresh, fetchedAt: now, fetchedAtIso: nowIso });
        if (mountedRef.current) {
          setData(fresh);
          setLastUpdatedAt(nowIso);
        }
      } catch (error) {
        console.error('ERP dashboard load error:', error);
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
