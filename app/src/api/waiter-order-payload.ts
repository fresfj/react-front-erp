/**
 * app/src/api/waiter-order-payload.ts
 *
 * Pure helper that builds the Firestore payload for a waiter table order.
 * No Firebase imports — safe to unit-test in Node.
 */

import type { WaiterTableOrderItem } from '@erp/core';

import { roundMoney } from '@erp/core';

// ----------------------------------------------------------------------

export type WaiterOrderDoc = {
  code: string;
  status: 'accepted';
  fulfillmentStatus: 'preparing';
  customerName: string;
  customerPhone: string;
  deliveryType: 'table';
  deliveryFee: 0;
  paymentMethod: 'cash';
  paymentChannel: 'on_delivery';
  paymentStatus: 'pay_on_delivery';
  orderSource: 'waiter';
  requestedByType: 'waiter';
  tableId: string;
  tableNumber: string;
  tableSessionId: string;
  waiterUid: string;
  waiterName: string;
  items: WaiterTableOrderItem[];
  subtotal: number;
  total: number;
  notes?: string;
  acceptedByUid: string;
  acceptedAt: string;
  preparingAt: string;
  createdAt: string;
  updatedAt: string;
};

export type BuildWaiterOrderDocParams = {
  code: string;
  tableId: string;
  tableNumber: string;
  sessionId: string;
  waiterUid: string;
  waiterName: string;
  customerName?: string;
  customerPhone?: string;
  items: WaiterTableOrderItem[];
  notes?: string;
  nowIso: string;
};

/**
 * Build the Firestore document for a waiter kitchen order.
 *
 * customerName on order: `Mesa ${tableNumber} · ${name}` when name exists,
 * else `Mesa ${tableNumber}`.
 *
 * The returned doc satisfies `isValidWaiterTableOrder` from @erp/core.
 */
export function buildWaiterOrderDoc(params: BuildWaiterOrderDocParams): WaiterOrderDoc {
  const {
    code,
    tableId,
    tableNumber,
    sessionId,
    waiterUid,
    waiterName,
    customerName,
    customerPhone,
    items,
    notes,
    nowIso,
  } = params;

  const subtotal = roundMoney(items.reduce((acc, i) => acc + Number(i.lineTotal || 0), 0));

  const displayCustomerName = customerName
    ? `Mesa ${tableNumber} · ${customerName}`
    : `Mesa ${tableNumber}`;

  const doc: WaiterOrderDoc = {
    code,
    status: 'accepted',
    fulfillmentStatus: 'preparing',
    customerName: displayCustomerName,
    customerPhone: customerPhone ?? '',
    deliveryType: 'table',
    deliveryFee: 0,
    paymentMethod: 'cash',
    paymentChannel: 'on_delivery',
    paymentStatus: 'pay_on_delivery',
    orderSource: 'waiter',
    requestedByType: 'waiter',
    tableId,
    tableNumber,
    tableSessionId: sessionId,
    waiterUid,
    waiterName,
    items,
    subtotal,
    total: subtotal,
    acceptedByUid: waiterUid,
    acceptedAt: nowIso,
    preparingAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const trimmedNotes = notes?.trim();
  if (trimmedNotes) {
    doc.notes = trimmedNotes;
  }

  return doc;
}
