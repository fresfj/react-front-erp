/**
 * app/src/api/tables.ts
 *
 * Subscribe-only APIs for DiningTable and TableSession (Task 6).
 * Write APIs for table sessions and kitchen orders (Task 7):
 *   openNewTableSession, submitWaiterTableOrder, closeTableSession,
 *   dismissTablePendingAlert.
 *
 * Mirrors logic from web src/api/firestore/tables.ts.
 * On snapshot success, writes to read-cache so UI can hydrate from AsyncStorage
 * before the first live update arrives.
 */

import type { Unsubscribe } from 'firebase/firestore';

import type {
  DiningTable,
  TableSession,
  DiningTableStatus,
  TablePendingAlert,
} from '@erp/core';

import {
  doc,
  getDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  updateDoc,
  writeBatch,
  deleteField,
} from 'firebase/firestore';
import { computeTableSessionTotals, isValidWaiterTableOrder, roundMoney } from '@erp/core';

import { db } from '@/lib/firebase';
import { saveReadCache } from '@/lib/read-cache';

import type { SessionOrderSummary } from './orders';

import { checkHasOpenCashSession, listCashSessions } from './cash';
import { enqueueNfceAfterSale } from './nfce';
import { omitUndefined } from './omit-undefined';
import { enterpriseCollection, enterpriseDoc } from './paths';
import { buildWaiterOrderDoc } from './waiter-order-payload';

// ----------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------

function optStr(val: unknown): string | undefined {
  if (val == null || val === '') return undefined;
  return String(val);
}

/** 10/11 national digits after stripping non-digits and optional leading 55 at 12/13 length. */
function normalizeNationalPhone(raw: unknown): string {
  let digits = String(raw || '').replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  return digits;
}

function isCompleteNationalPhone(raw: unknown): boolean {
  const digits = normalizeNationalPhone(raw);
  return digits.length === 10 || digits.length === 11;
}

function mapClaimedBy(raw: unknown): TableSession['claimedBy'] {
  if (raw === 'customer' || raw === 'waiter') return raw;
  return undefined;
}

export function normalizeTableCode(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function mapTable(id: string, data: Record<string, unknown>): DiningTable {
  const status: DiningTableStatus =
    data.status === 'occupied' || data.status === 'closing' ? data.status : 'available';

  return {
    id,
    number: String(data.number ?? ''),
    label: optStr(data.label),
    area: optStr(data.area),
    capacity: typeof data.capacity === 'number' ? data.capacity : undefined,
    qrCodeSlug: String(data.qrCodeSlug ?? normalizeTableCode(String(data.number ?? id))),
    status,
    acceptingOrders: data.acceptingOrders !== false,
    activeSessionId: optStr(data.activeSessionId),
    waiterUid: optStr(data.waiterUid),
    waiterName: optStr(data.waiterName),
    customerName: optStr(data.customerName),
    customerPhone: optStr(data.customerPhone),
    pendingAlert:
      data.pendingAlert && typeof data.pendingAlert === 'object'
        ? (() => {
            const raw = data.pendingAlert as Record<string, unknown>;
            if (!raw.id) return undefined;
            const rawType = String(raw.type || 'waiter_call');
            const type: TablePendingAlert['type'] =
              rawType === 'bill_payment_online' || rawType === 'bill_payment_table'
                ? rawType
                : 'waiter_call';
            return {
              id: String(raw.id),
              type,
              tableId: String(raw.tableId || id),
              tableNumber: String(raw.tableNumber || data.number || ''),
              tableArea: optStr(raw.tableArea),
              sessionId: optStr(raw.sessionId),
              waiterName: optStr(raw.waiterName),
              customerName: optStr(raw.customerName),
              amount: typeof raw.amount === 'number' ? raw.amount : undefined,
              paymentMethod: optStr(raw.paymentMethod),
              splitMode: optStr(raw.splitMode),
              includeServiceFee: raw.includeServiceFee !== false,
              createdAt: String(raw.createdAt || ''),
            } satisfies TablePendingAlert;
          })()
        : undefined,
    active: data.active !== false,
    createdAt: String(data.createdAt ?? ''),
    updatedAt: String(data.updatedAt ?? ''),
  };
}

function mapTableSession(id: string, data: Record<string, unknown>): TableSession {
  return {
    id,
    tableId: String(data.tableId ?? ''),
    tableNumber: String(data.tableNumber ?? ''),
    status: data.status === 'closed' ? 'closed' : 'open',
    openedByType: data.openedByType === 'customer' ? 'customer' : 'waiter',
    waiterUid: optStr(data.waiterUid),
    waiterName: optStr(data.waiterName),
    customerName: optStr(data.customerName),
    customerPhone: optStr(data.customerPhone),
    orderIds: Array.isArray(data.orderIds) ? data.orderIds.map(String) : [],
    subtotal: Number(data.subtotal ?? 0),
    serviceFeePercent:
      typeof data.serviceFeePercent === 'number' ? data.serviceFeePercent : undefined,
    serviceFeeAmount:
      typeof data.serviceFeeAmount === 'number' ? data.serviceFeeAmount : undefined,
    total: Number(data.total ?? 0),
    saleId: optStr(data.saleId),
    cashSessionId: optStr(data.cashSessionId),
    openedAt: String(data.openedAt ?? ''),
    closedAt: optStr(data.closedAt),
    claimedAt: optStr(data.claimedAt),
    claimedBy: mapClaimedBy(data.claimedBy),
    updatedAt: String(data.updatedAt ?? ''),
  };
}

// ----------------------------------------------------------------------
// Code generators
// ----------------------------------------------------------------------

function generateTableOrderCode(tableNumber: string): string {
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const cleanNum = tableNumber.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'M';
  return `MS-${cleanNum}-${suffix}`;
}

function generateSaleCode(): string {
  const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `VD-${ymd}-${suffix}`;
}

// ----------------------------------------------------------------------
// Cash guard (required before every write)
// ----------------------------------------------------------------------

const CASH_ERROR = 'Abra o caixa no ERP antes de continuar.';

async function requireOpenCash(enterpriseId: string): Promise<string> {
  const sessions = await listCashSessions(enterpriseId);
  if (!checkHasOpenCashSession(sessions)) {
    throw new Error(CASH_ERROR);
  }
  const open = sessions
    .filter((s) => s.status === 'open')
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt))[0];
  return open.id;
}

// ----------------------------------------------------------------------
// Payment method type
// ----------------------------------------------------------------------

export type AppPayOnDeliveryMethod = 'cash' | 'pix' | 'credit_card' | 'debit_card';

// ----------------------------------------------------------------------
// CMV helpers — mirrors web src/api/firestore/tables.ts
// ----------------------------------------------------------------------

/**
 * Slim product shape required to resolve unit cost at session close.
 * Task 10 UI will pass WaiterProduct[] (which satisfies this contract).
 */
export type CloseSessionProduct = {
  id: string;
  costPrice?: number;
  isCombo?: boolean;
  comboItems?: { productId: string; qty: number }[];
};

function resolveProductUnitCost(
  productId: string,
  productsById: Map<string, CloseSessionProduct>
): number {
  const prod = productsById.get(productId);
  if (!prod) return 0;
  if (typeof prod.costPrice === 'number' && prod.costPrice > 0) {
    return roundMoney(prod.costPrice);
  }
  if (prod.isCombo && Array.isArray(prod.comboItems) && prod.comboItems.length > 0) {
    const sum = prod.comboItems.reduce((acc, ci) => {
      const comp = productsById.get(ci.productId);
      return acc + Number(comp?.costPrice || 0) * Number(ci.qty || 1);
    }, 0);
    return roundMoney(sum);
  }
  return 0;
}

// ----------------------------------------------------------------------
// Public subscriptions (subscribe-only — no writes)
// ----------------------------------------------------------------------

/**
 * Subscribe to all tables ordered by number asc.
 * Writes cache on each snapshot so UI can hydrate offline.
 */
export function subscribeTables(
  enterpriseId: string,
  cb: (rows: DiningTable[]) => void
): Unsubscribe {
  const col = enterpriseCollection(enterpriseId, 'tables');
  const q = query(col, orderBy('number', 'asc'));

  return onSnapshot(q, (snap) => {
    const rows = snap.docs.map((d) => mapTable(d.id, d.data() as Record<string, unknown>));
    saveReadCache(enterpriseId, 'tables', rows);
    cb(rows);
  });
}

/**
 * Subscribe to open table sessions.
 * Writes cache on each snapshot so UI can hydrate offline.
 */
export function subscribeOpenTableSessions(
  enterpriseId: string,
  cb: (rows: TableSession[]) => void
): Unsubscribe {
  const col = enterpriseCollection(enterpriseId, 'tableSessions');
  const q = query(col, where('status', '==', 'open'));

  return onSnapshot(q, (snap) => {
    const rows = snap.docs.map((d) =>
      mapTableSession(d.id, d.data() as Record<string, unknown>)
    );
    saveReadCache(enterpriseId, 'sessions', rows);
    cb(rows);
  });
}

// ----------------------------------------------------------------------
// Waiter Write Operations
// ----------------------------------------------------------------------

/**
 * Open a new individual comanda (table session) for a table.
 * Requires an open cash session.
 */
export async function openNewTableSession(
  enterpriseId: string,
  params: {
    table: DiningTable;
    customerName: string;
    customerPhone?: string;
    waiterUid: string;
    waiterName: string;
  }
): Promise<string> {
  const { table, customerName, customerPhone, waiterUid, waiterName } = params;
  const cleanName = customerName.trim();
  if (!cleanName) {
    throw new Error('Informe o nome da comanda (ex.: João, Maria).');
  }
  const phoneDigits = normalizeNationalPhone(customerPhone);
  if (!isCompleteNationalPhone(phoneDigits)) {
    throw new Error('Informe o telefone/WhatsApp com DDD.');
  }

  await requireOpenCash(enterpriseId);

  const ts = new Date().toISOString();
  const wb = writeBatch(db);
  const sessionRef = doc(enterpriseCollection(enterpriseId, 'tableSessions'));
  const tableRef = doc(enterpriseCollection(enterpriseId, 'tables'), table.id);

  wb.set(
    sessionRef,
    omitUndefined({
      tableId: table.id,
      tableNumber: table.number,
      status: 'open',
      openedByType: 'waiter',
      waiterUid,
      waiterName,
      customerName: cleanName,
      customerPhone: phoneDigits,
      claimedBy: 'waiter',
      orderIds: [],
      subtotal: 0,
      total: 0,
      openedAt: ts,
      updatedAt: ts,
    } as Record<string, unknown>)
  );

  wb.update(tableRef, {
    status: 'occupied',
    activeSessionId: table.activeSessionId || sessionRef.id,
    waiterUid: table.waiterUid || waiterUid,
    waiterName: table.waiterName || waiterName,
    customerName: table.customerName || cleanName,
    updatedAt: ts,
  });

  await wb.commit();
  return sessionRef.id;
}

/**
 * Submit a kitchen order for a table session.
 * Requires an open cash session.
 */
export async function submitWaiterTableOrder(
  enterpriseId: string,
  params: {
    table: DiningTable;
    activeSession?: TableSession | null;
    waiterUid: string;
    waiterName: string;
    customerName?: string;
    customerPhone?: string;
    items: {
      productId: string;
      productName: string;
      productSku: string;
      unit: string;
      qty: number;
      unitPrice: number;
      lineTotal: number;
      notes?: string;
      complements?: unknown[];
    }[];
    notes?: string;
  }
): Promise<{ orderId: string; sessionId: string; code: string }> {
  const {
    table,
    activeSession,
    waiterUid,
    waiterName,
    customerName,
    customerPhone,
    items,
    notes,
  } = params;

  if (!items.length) {
    throw new Error('Adicione pelo menos um item ao pedido da mesa.');
  }

  await requireOpenCash(enterpriseId);

  const ts = new Date().toISOString();
  const orderSubtotal = roundMoney(items.reduce((acc, i) => acc + Number(i.lineTotal || 0), 0));
  const code = generateTableOrderCode(table.number);

  const wb = writeBatch(db);
  const orderRef = doc(enterpriseCollection(enterpriseId, 'onlineOrders'));
  const tableRef = doc(enterpriseCollection(enterpriseId, 'tables'), table.id);

  const linkedCustomerName =
    activeSession?.customerName || customerName?.trim() || table.customerName;
  const linkedCustomerPhone =
    (isCompleteNationalPhone(activeSession?.customerPhone)
      ? activeSession?.customerPhone
      : undefined) ||
    (isCompleteNationalPhone(customerPhone) ? customerPhone : undefined) ||
    (isCompleteNationalPhone(table.customerPhone) ? table.customerPhone : undefined) ||
    activeSession?.customerPhone ||
    customerPhone?.trim() ||
    table.customerPhone;
  const linkedDigits = normalizeNationalPhone(linkedCustomerPhone);
  if (!isCompleteNationalPhone(linkedDigits)) {
    throw new Error('Informe o telefone/WhatsApp da comanda com DDD.');
  }

  let sessionId = activeSession?.id ?? '';

  if (activeSession) {
    const sessionRef = doc(
      enterpriseCollection(enterpriseId, 'tableSessions'),
      activeSession.id
    );
    const nextSubtotal = roundMoney(activeSession.subtotal + orderSubtotal);
    wb.update(
      sessionRef,
      omitUndefined({
        orderIds: [...activeSession.orderIds, orderRef.id],
        subtotal: nextSubtotal,
        total: nextSubtotal,
        waiterUid: activeSession.waiterUid || waiterUid,
        waiterName: activeSession.waiterName || waiterName,
        customerName: linkedCustomerName || undefined,
        customerPhone: linkedDigits,
        updatedAt: ts,
      } as Record<string, unknown>) as Record<string, unknown>
    );
  } else {
    const sessionRef = doc(enterpriseCollection(enterpriseId, 'tableSessions'));
    sessionId = sessionRef.id;
    wb.set(
      sessionRef,
      omitUndefined({
        tableId: table.id,
        tableNumber: table.number,
        status: 'open',
        openedByType: 'waiter',
        claimedBy: 'waiter',
        waiterUid,
        waiterName,
        customerName: linkedCustomerName || undefined,
        customerPhone: linkedDigits,
        orderIds: [orderRef.id],
        subtotal: orderSubtotal,
        total: orderSubtotal,
        openedAt: ts,
        updatedAt: ts,
      } as Record<string, unknown>)
    );
  }

  const orderDoc = buildWaiterOrderDoc({
    code,
    tableId: table.id,
    tableNumber: table.number,
    sessionId,
    waiterUid,
    waiterName,
    customerName: linkedCustomerName,
    customerPhone: linkedDigits,
    items,
    notes,
    nowIso: ts,
  });

  if (!isValidWaiterTableOrder(orderDoc)) {
    throw new Error('Pedido inválido: verifique os itens e tente novamente.');
  }

  wb.set(orderRef, omitUndefined(orderDoc as unknown as Record<string, unknown>));

  wb.update(tableRef, {
    status: 'occupied',
    activeSessionId: table.activeSessionId || sessionId,
    waiterUid: table.waiterUid || waiterUid,
    waiterName: table.waiterName || waiterName,
    updatedAt: ts,
  });

  await wb.commit();
  return { orderId: orderRef.id, sessionId, code };
}

/**
 * Close a table session, generate a sale, and mark all orders as delivered.
 * Requires an open cash session.
 * Best-effort NFC-e emission after the sale is committed.
 */
export async function closeTableSession(
  enterpriseId: string,
  params: {
    table: DiningTable;
    session: TableSession;
    remainingOpenSessions?: TableSession[];
    sessionOrders: SessionOrderSummary[];
    products?: CloseSessionProduct[];
    paymentMethod: AppPayOnDeliveryMethod;
    includeServiceFee: boolean;
    closedByUid: string;
    closedByEmail?: string;
    closedByName: string;
  }
): Promise<{ saleId: string }> {
  const {
    table,
    session,
    remainingOpenSessions = [],
    sessionOrders,
    products = [],
    paymentMethod,
    includeServiceFee,
    closedByUid,
    closedByEmail,
    closedByName,
  } = params;

  const cashSessionId = await requireOpenCash(enterpriseId);

  const ts = new Date().toISOString();

  const orderTotals =
    sessionOrders.length > 0 ? sessionOrders.map((o) => o.total) : [session.subtotal];

  const { subtotal, serviceFeePercent, serviceFeeAmount, total } = computeTableSessionTotals({
    orderTotals,
    includeServiceFee,
  });

  const allItems = sessionOrders.flatMap((o) => o.items);
  const productsById = new Map<string, CloseSessionProduct>();
  products.forEach((p) => productsById.set(p.id, p));

  const persistedItems = allItems.map((item) => {
    const unitCost = resolveProductUnitCost(item.productId, productsById);
    return {
      productId: item.productId,
      productName: item.productName,
      productSku: item.productSku,
      unit: item.unit,
      qty: item.qty,
      unitPrice: item.unitPrice,
      unitCost,
      lineTotal: item.lineTotal,
    };
  });

  const totalCost = roundMoney(
    persistedItems.reduce((acc, item) => acc + item.unitCost * Number(item.qty || 0), 0)
  );
  const grossProfit = roundMoney(total - totalCost);

  const wb = writeBatch(db);
  const saleRef = doc(enterpriseCollection(enterpriseId, 'sales'));

  wb.set(
    saleRef,
    omitUndefined({
      code: generateSaleCode(),
      customerName: session.customerName
        ? `Mesa ${table.number} · ${session.customerName}`
        : `Mesa ${table.number}`,
      customerPhone: session.customerPhone || '',
      sellerUid: closedByUid,
      sellerEmail: closedByEmail || undefined,
      items: persistedItems,
      subtotal,
      discountAmount: 0,
      discountPercent: 0,
      deliveryFee: serviceFeeAmount,
      total,
      totalCost,
      grossProfit,
      payments: [{ method: paymentMethod, amount: total }],
      paidAmount: total,
      changeAmount: 0,
      deliveryType: 'pickup',
      notes: includeServiceFee
        ? `Mesa ${table.number}${session.customerName ? ` (${session.customerName})` : ''} · Garçom: ${closedByName} · Taxa de serviço 10% (${serviceFeeAmount.toFixed(2)})`
        : `Mesa ${table.number}${session.customerName ? ` (${session.customerName})` : ''} · Garçom: ${closedByName}`,
      channel: 'table',
      tableId: table.id,
      tableNumber: table.number,
      tableSessionId: session.id,
      cashSessionId,
      status: 'completed',
      createdAt: ts,
      updatedAt: ts,
    } as Record<string, unknown>)
  );

  // Mark all session orders as delivered / finished in Kanban
  sessionOrders.forEach((ord) => {
    const orderRef = doc(enterpriseCollection(enterpriseId, 'onlineOrders'), ord.id);
    wb.update(orderRef, {
      fulfillmentStatus: 'delivered',
      saleId: saleRef.id,
      cashSessionId,
      deliveredAt: ts,
      updatedAt: ts,
    });
  });

  // Close this table session
  const sessionRef = doc(enterpriseCollection(enterpriseId, 'tableSessions'), session.id);
  wb.update(sessionRef, {
    status: 'closed',
    subtotal,
    serviceFeePercent,
    serviceFeeAmount,
    total,
    saleId: saleRef.id,
    cashSessionId,
    closedAt: ts,
    updatedAt: ts,
  });

  // Keep table occupied if other individual comandas are still open; otherwise free table
  const tableRef = doc(enterpriseCollection(enterpriseId, 'tables'), table.id);
  const nextRemaining = remainingOpenSessions.find((s) => s.id !== session.id);
  if (nextRemaining) {
    wb.update(tableRef, {
      status: 'occupied',
      activeSessionId: nextRemaining.id,
      customerName: nextRemaining.customerName || '',
      customerPhone: nextRemaining.customerPhone || '',
      waiterUid: nextRemaining.waiterUid || '',
      waiterName: nextRemaining.waiterName || '',
      updatedAt: ts,
    });
  } else {
    wb.update(tableRef, {
      status: 'available',
      activeSessionId: '',
      waiterUid: '',
      waiterName: '',
      customerName: '',
      customerPhone: '',
      updatedAt: ts,
    });
  }

  await wb.commit();

  // Best-effort NFC-e — failure must NOT roll back the sale
  try {
    const entSnap = await getDoc(enterpriseDoc(enterpriseId));
    const nfceEnabled = entSnap.exists()
      ? Boolean((entSnap.data() as Record<string, unknown>).nfceEnabled)
      : false;
    await enqueueNfceAfterSale(enterpriseId, saleRef.id, nfceEnabled);
  } catch {
    // Sale already persisted; NFC-e can retry later
  }

  return { saleId: saleRef.id };
}

/**
 * Dismiss the pending alert badge on a table.
 * Matches web: delete pendingAlert without requiring open cash.
 */
export async function dismissTablePendingAlert(
  enterpriseId: string,
  tableId: string
): Promise<void> {
  const ref = doc(enterpriseCollection(enterpriseId, 'tables'), tableId);
  await updateDoc(ref, {
    pendingAlert: deleteField(),
    updatedAt: new Date().toISOString(),
  });
}
