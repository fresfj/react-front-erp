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
  query,
  where,
  orderBy,
  onSnapshot,
  updateDoc,
  writeBatch,
  deleteField,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { isValidWaiterTableOrder, roundMoney } from '@erp/core';

import { db, functions } from '@/lib/firebase';
import { saveReadCache } from '@/lib/read-cache';

import type { SessionOrderSummary } from './orders';

import { checkHasOpenCashSession, listCashSessions } from './cash';
import { omitUndefined } from './omit-undefined';
import { enterpriseCollection } from './paths';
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
    amountPaid: typeof data.amountPaid === 'number' ? data.amountPaid : undefined,
    remainingSubtotal:
      typeof data.remainingSubtotal === 'number' ? data.remainingSubtotal : undefined,
    allocatedSubtotal:
      typeof data.allocatedSubtotal === 'number' ? data.allocatedSubtotal : undefined,
    paidItemKeys: Array.isArray(data.paidItemKeys) ? data.paidItemKeys.map(String) : undefined,
    saleIds: Array.isArray(data.saleIds) ? data.saleIds.map(String) : undefined,
    peopleSplitCount:
      typeof data.peopleSplitCount === 'number' ? data.peopleSplitCount : undefined,
    peopleSharesPaid:
      typeof data.peopleSharesPaid === 'number' ? data.peopleSharesPaid : undefined,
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

/**
 * Slim product shape kept on `closeTableSession` so existing call sites stay valid.
 * Unit cost is resolved on the Function.
 */
export type CloseSessionProduct = {
  id: string;
  costPrice?: number;
  isCombo?: boolean;
  comboItems?: { productId: string; qty: number }[];
};

export type SettleTableSessionPaymentInput = {
  sessionId: string;
  splitMode: 'full' | 'items' | 'people' | 'custom';
  paymentMethod: AppPayOnDeliveryMethod;
  includeServiceFee: boolean;
  itemKeys?: string[];
  peopleCount?: number;
  customAmount?: number;
};

export async function settleTableSessionPayment(
  enterpriseId: string,
  input: SettleTableSessionPaymentInput
): Promise<{
  saleId: string;
  remainingSubtotal: number;
  remainingAmount: number;
  sessionClosed: boolean;
}> {
  const fn = httpsCallable(functions, 'settleTableSessionPayment');
  const result = await fn({ enterpriseId, ...input });
  return result.data as {
    saleId: string;
    remainingSubtotal: number;
    remainingAmount: number;
    sessionClosed: boolean;
  };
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
      amountPaid: 0,
      remainingSubtotal: 0,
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
        remainingSubtotal: roundMoney(
          (typeof activeSession.remainingSubtotal === 'number'
            ? activeSession.remainingSubtotal
            : activeSession.subtotal) + orderSubtotal
        ),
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
        amountPaid: 0,
        remainingSubtotal: orderSubtotal,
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
 * Close a table session by settling the remaining amount (`splitMode: 'full'`).
 * The Function writes the sale, closes the session, and handles NFC-e.
 * Extra product/order args stay on the signature so existing call sites remain valid.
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
  const { session, paymentMethod, includeServiceFee } = params;

  const settled = await settleTableSessionPayment(enterpriseId, {
    sessionId: session.id,
    splitMode: 'full',
    paymentMethod,
    includeServiceFee,
  });
  return { saleId: settled.saleId };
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
