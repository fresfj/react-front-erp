/**
 * app/src/api/orders.ts
 *
 * Read-only helpers for online orders.
 * Write operations (kitchen orders) are in tables.ts via submitWaiterTableOrder.
 */

import { getDocs, query, where } from 'firebase/firestore';

import { enterpriseCollection } from './paths';

// ----------------------------------------------------------------------

/**
 * Minimal order shape needed to close a table session.
 * Matches the subset consumed by closeTableSession in tables.ts.
 */
export type SessionOrderSummary = {
  id: string;
  items: Array<{
    productId: string;
    productName: string;
    productSku: string;
    unit: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
    notes?: string;
  }>;
  total: number;
};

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
