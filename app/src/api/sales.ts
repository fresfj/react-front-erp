/**
 * app/src/api/sales.ts
 *
 * PDV (waiter / kiosk) sale API.
 *
 * createPosSale:
 *   1. Verifies an open cash session exists (throws if not).
 *   2. Loads all batches for the enterprise and picks FIFO per item.
 *   3. Writes sale + stock movements + batch decrements atomically.
 *   4. Best-effort: enqueues NFC-e after a successful commit.
 *
 * Payment methods accepted: cash | pix | credit_card | debit_card.
 * No delivery, no store credit, no discount in this slice.
 */

import { doc, getDoc, getDocs, writeBatch } from 'firebase/firestore';

import { hasOpenCashSession, roundMoney } from '@erp/core';

import { db } from '@/lib/firebase';

import { enqueueNfceAfterSale } from './nfce';
import { omitUndefined } from './omit-undefined';
import { listCashSessions } from './cash';
import { enterpriseCollection, enterpriseDoc } from './paths';
import { generatePosSaleCode, pickFifoBatch } from '../lib/pos-fifo';

import type { PosBatch } from '../lib/pos-fifo';

// ----------------------------------------------------------------------

export type PosPaymentMethod = 'cash' | 'pix' | 'credit_card' | 'debit_card';

export type PosPaymentInput = {
  method: PosPaymentMethod;
  amount: number;
};

export type PosSaleItemInput = {
  productId: string;
  productName: string;
  productSku: string;
  unit: string;
  qty: number;
  unitPrice: number;
  unitCost: number;
};

export type CreatePosSaleInput = {
  /** Optional sale code — generated automatically when omitted. */
  code?: string;
  sellerUid?: string;
  sellerEmail?: string;
  items: PosSaleItemInput[];
  /** Pre-computed subtotal (sum of qty × unitPrice). */
  subtotal: number;
  /** Pre-computed grand total (equals subtotal for PDV — no delivery / surcharge here). */
  total: number;
  totalCost: number;
  grossProfit: number;
  payments: PosPaymentInput[];
  paidAmount: number;
  changeAmount: number;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
};

// ----------------------------------------------------------------------

function mapBatch(id: string, data: Record<string, unknown>): PosBatch {
  return {
    id,
    productId: String(data.productId ?? ''),
    remainingQty: Number(data.remainingQty ?? 0),
    active: data.active !== false,
    createdAt: String(data.createdAt ?? ''),
    lotCode: typeof data.lotCode === 'string' && data.lotCode ? data.lotCode : undefined,
    unitCost: typeof data.unitCost === 'number' ? data.unitCost : undefined,
  };
}

// ----------------------------------------------------------------------

/**
 * Creates a POS sale atomically in Firestore.
 *
 * Throws:
 *   - `'Abra o caixa no ERP antes de continuar.'`  — no open cash session.
 *   - `'Sem lote com saldo para o produto.'`        — tracked product with zero stock.
 *
 * Returns the new sale document ID.
 */
export async function createPosSale(
  enterpriseId: string,
  input: CreatePosSaleInput
): Promise<string> {
  // ── 1. Verify open cash session ────────────────────────────────────
  const sessions = await listCashSessions(enterpriseId);
  if (!hasOpenCashSession(sessions)) {
    throw new Error('Abra o caixa no ERP antes de continuar.');
  }
  const openSession = sessions.find((s) => s.status === 'open')!;

  // ── 2. Load all batches for this enterprise ────────────────────────
  const batchesSnap = await getDocs(enterpriseCollection(enterpriseId, 'batches'));
  const allBatches: PosBatch[] = batchesSnap.docs.map((d) =>
    mapBatch(d.id, d.data() as Record<string, unknown>)
  );

  // ── 3. Prepare Firestore references ───────────────────────────────
  const timestamp = new Date().toISOString();
  const salesCol = enterpriseCollection(enterpriseId, 'sales');
  const batchesCol = enterpriseCollection(enterpriseId, 'batches');
  const movementsCol = enterpriseCollection(enterpriseId, 'stockMovements');

  const code = input.code ?? generatePosSaleCode();
  const newSaleRef = doc(salesCol);
  const wb = writeBatch(db);

  // ── 4. Process items: pick FIFO batch, accumulate deductions ─────
  //
  // BUG-FIX: if two cart lines share the same FIFO batch, issuing two
  // wb.update() calls on the same doc would let the second overwrite the
  // first.  Instead we:
  //   a) collect the chosen batch + qty per line in one pass,
  //   b) accumulate total deductions per batchId,
  //   c) validate that no batch is over-consumed, then
  //   d) emit exactly ONE wb.update() per batch.

  type LineResolution = {
    item: PosSaleItemInput;
    chosenBatch: PosBatch | null;
  };

  // 4-a  Resolve FIFO batch for every line (no Firestore writes yet).
  const lineResolutions: LineResolution[] = input.items.map((item) => {
    const productBatches = allBatches.filter((b) => b.productId === item.productId);
    const hasTrackedBatches = productBatches.length > 0;

    let chosenBatch: PosBatch | null = null;
    if (hasTrackedBatches) {
      chosenBatch = pickFifoBatch(allBatches, item.productId);
      if (!chosenBatch) {
        throw new Error('Sem lote com saldo para o produto.');
      }
    }

    return { item, chosenBatch };
  });

  // 4-b  Accumulate total qty deducted per batchId.
  const batchDeductions = new Map<string, { batch: PosBatch; totalQty: number }>();
  for (const { item, chosenBatch } of lineResolutions) {
    if (!chosenBatch) continue;
    const entry = batchDeductions.get(chosenBatch.id);
    if (entry) {
      entry.totalQty += item.qty;
    } else {
      batchDeductions.set(chosenBatch.id, { batch: chosenBatch, totalQty: item.qty });
    }
  }

  // 4-c  Validate: total deduction must not exceed original remainingQty.
  for (const { batch, totalQty } of batchDeductions.values()) {
    if (totalQty > batch.remainingQty) {
      throw new Error('Sem lote com saldo para o produto.');
    }
  }

  // 4-d  Write ONE stockMovement OUT per line and ONE batch update per batch.
  const today = timestamp.slice(0, 10); // "YYYY-MM-DD"

  const persistedItems = lineResolutions.map(({ item, chosenBatch }) => {
    const unitCost =
      chosenBatch && typeof chosenBatch.unitCost === 'number'
        ? chosenBatch.unitCost
        : item.unitCost;

    // Stock movement OUT (one per sale line, date = today).
    const movRef = doc(movementsCol);
    wb.set(
      movRef,
      omitUndefined({
        productId: item.productId,
        productName: item.productName,
        productSku: item.productSku,
        unit: item.unit,
        batchId: chosenBatch?.id,
        lotCode: chosenBatch?.lotCode,
        type: 'OUT',
        qty: item.qty,
        unitCost,
        reason: `Sale ${code}`,
        refId: newSaleRef.id,
        createdBy: input.sellerUid,
        date: today,
        createdAt: timestamp,
      })
    );

    return omitUndefined({
      productId: item.productId,
      productName: item.productName,
      productSku: item.productSku,
      unit: item.unit,
      qty: item.qty,
      unitPrice: item.unitPrice,
      unitCost,
      lineTotal: roundMoney(item.qty * item.unitPrice),
      batchId: chosenBatch?.id,
      lotCode: chosenBatch?.lotCode,
    });
  });

  const totalCost = roundMoney(
    persistedItems.reduce(
      (acc, item) => acc + Number(item.unitCost || 0) * Number(item.qty || 0),
      0
    )
  );
  const grossProfit = roundMoney(input.total - totalCost);

  // Write exactly one wb.update() per batch (accumulated deduction).
  for (const { batch, totalQty } of batchDeductions.values()) {
    const nextRemaining = Math.max(0, batch.remainingQty - totalQty);
    wb.update(doc(batchesCol, batch.id), {
      remainingQty: nextRemaining,
      updatedAt: timestamp,
    });
  }

  // ── 5. Write sale document ─────────────────────────────────────────
  wb.set(
    newSaleRef,
    omitUndefined({
      code,
      customerName: input.customerName?.trim() || undefined,
      customerPhone: input.customerPhone?.trim() || undefined,
      sellerUid: input.sellerUid,
      sellerEmail: input.sellerEmail,
      items: persistedItems,
      subtotal: input.subtotal,
      discountAmount: 0,
      discountPercent: 0,
      total: input.total,
      totalCost,
      grossProfit,
      payments: input.payments.map((p) => ({ method: p.method, amount: p.amount })),
      paidAmount: input.paidAmount,
      changeAmount: input.changeAmount,
      channel: 'pos',
      cashSessionId: openSession.id,
      notes: input.notes,
      status: 'completed',
      createdAt: timestamp,
      updatedAt: timestamp,
    })
  );

  await wb.commit();

  // ── 6. Best-effort NFC-e ───────────────────────────────────────────
  // Failure must NOT undo the sale — always swallow errors.
  try {
    const entSnap = await getDoc(enterpriseDoc(enterpriseId));
    const entData = entSnap.data() as Record<string, unknown> | undefined;
    const nfceEnabled = entData?.nfceEnabled === true;
    await enqueueNfceAfterSale(enterpriseId, newSaleRef.id, nfceEnabled);
  } catch {
    // Offline or CF unreachable — sale is already committed.
  }

  return newSaleRef.id;
}
