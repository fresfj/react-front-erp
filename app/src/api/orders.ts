/**
 * app/src/api/orders.ts
 *
 * Read-only helpers for online orders.
 * Write operations (kitchen orders) are in tables.ts via submitWaiterTableOrder.
 */

import type { Unsubscribe } from 'firebase/firestore';

import {
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

import { functions } from '@/lib/firebase';

import { enterpriseCollection } from './paths';

// ----------------------------------------------------------------------

export type TableOrderFulfillment =
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered';

export type TableSessionOrder = {
  id: string;
  tableId: string;
  tableSessionId: string;
  code: string;
  status: string;
  fulfillmentStatus: TableOrderFulfillment;
  items: { productName: string; qty: number }[];
  createdAt: string;
};

/**
 * Minimal order shape needed to close a table session.
 * Matches the subset consumed by closeTableSession in tables.ts.
 */
export type SessionOrderSummary = {
  id: string;
  items: {
    productId: string;
    productName: string;
    productSku: string;
    unit: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
    notes?: string;
  }[];
  total: number;
};

function chunkIds(ids: string[], size: number): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

function mapTableSessionOrder(id: string, data: Record<string, unknown>): TableSessionOrder | null {
  if (String(data.status ?? '') !== 'accepted') return null;
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const fulfillment = String(data.fulfillmentStatus ?? 'preparing');
  const allowed: TableOrderFulfillment[] = [
    'accepted',
    'preparing',
    'ready',
    'out_for_delivery',
    'delivered',
  ];
  return {
    id,
    tableId: String(data.tableId ?? ''),
    tableSessionId: String(data.tableSessionId ?? ''),
    code: String(data.code ?? id),
    status: 'accepted',
    fulfillmentStatus: (allowed.includes(fulfillment as TableOrderFulfillment)
      ? fulfillment
      : 'preparing') as TableOrderFulfillment,
    items: rawItems
      .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
      .map((i) => ({
        productName: String(i.productName ?? ''),
        qty: Number(i.qty ?? 0),
      })),
    createdAt: String(data.createdAt ?? ''),
  };
}

/**
 * List all online orders belonging to a specific table session.
 * Used by the UI before calling closeTableSession so it can pass
 * the orders to include in the generated sale.
 */
export async function listSessionOrders(
  enterpriseId: string,
  sessionId: string
): Promise<SessionOrderSummary[]> {
  const col = enterpriseCollection(enterpriseId, 'onlineOrders');
  const q = query(col, where('tableSessionId', '==', sessionId));
  const snap = await getDocs(q);

  return snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    const rawItems = Array.isArray(data.items) ? data.items : [];

    const items = rawItems
      .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
      .map((i) => ({
        productId: String(i.productId ?? ''),
        productName: String(i.productName ?? ''),
        productSku: String(i.productSku ?? ''),
        unit: String(i.unit ?? 'un'),
        qty: Number(i.qty ?? 0),
        unitPrice: Number(i.unitPrice ?? 0),
        lineTotal: Number(i.lineTotal ?? 0),
        ...(i.notes != null ? { notes: String(i.notes) } : {}),
      }));

    return {
      id: d.id,
      items,
      total: Number(data.total ?? 0),
    };
  });
}

export function subscribeTableOrders(
  enterpriseId: string,
  sessionIds: string[],
  cb: (rows: TableSessionOrder[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const unique = [...new Set(sessionIds.filter(Boolean))];
  if (!enterpriseId || unique.length === 0) {
    cb([]);
    return () => undefined;
  }

  const col = enterpriseCollection(enterpriseId, 'onlineOrders');
  const buckets = new Map<string, TableSessionOrder[]>();
  const unsubs = chunkIds(unique, 10).map((chunk) => {
    const key = chunk.join(',');
    const q = query(col, where('tableSessionId', 'in', chunk), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
          .map((d) => mapTableSessionOrder(d.id, d.data() as Record<string, unknown>))
          .filter((row): row is TableSessionOrder => row != null);
        buckets.set(key, rows);
        const merged = [...buckets.values()].flat();
        merged.sort((a, b) => {
          if (!a.createdAt && !b.createdAt) return 0;
          if (!a.createdAt) return 1;
          if (!b.createdAt) return -1;
          return a.createdAt.localeCompare(b.createdAt);
        });
        cb(merged);
      },
      (err) => {
        onError?.(err);
      }
    );
  });

  return () => {
    unsubs.forEach((u) => u());
  };
}

export type KitchenReadyOrder = {
  id: string;
  tableId: string;
  tableNumber: string;
  code: string;
};

export function subscribeReadyTableOrders(
  enterpriseId: string,
  cb: (rows: KitchenReadyOrder[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!enterpriseId) {
    cb([]);
    return () => undefined;
  }

  const col = enterpriseCollection(enterpriseId, 'onlineOrders');
  const q = query(col, where('fulfillmentStatus', '==', 'ready'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          if (String(data.status ?? '') !== 'accepted') return null;
          if (String(data.deliveryType ?? '') !== 'table') return null;
          const tableId = String(data.tableId ?? '');
          if (!tableId) return null;
          return {
            id: d.id,
            tableId,
            tableNumber: String(data.tableNumber ?? ''),
            code: String(data.code ?? d.id),
          };
        })
        .filter((row): row is KitchenReadyOrder => row != null);
      cb(rows);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function deliverTableOrder(
  enterpriseId: string,
  orderId: string
): Promise<{ fulfillmentStatus: string }> {
  const fn = httpsCallable<
    { enterpriseId: string; orderId: string; fulfillmentStatus: 'delivered' },
    { fulfillmentStatus: string }
  >(functions, 'updateOnlineOrderStatus');
  const result = await fn({ enterpriseId, orderId, fulfillmentStatus: 'delivered' });
  return result.data;
}