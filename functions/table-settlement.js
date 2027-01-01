const { HttpsError } = require('firebase-functions/v2/https');

const PAYMENT_METHODS = new Set(['cash', 'pix', 'credit_card', 'debit_card']);
const SPLIT_MODES = new Set(['full', 'items', 'people', 'custom']);
const RATE_LIMIT_MAX = 30;
const RATE_WINDOW_MS = 10 * 60 * 1000;

function roundMoney(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function computeTableSessionTotals(orderTotals, includeServiceFee) {
  const subtotal = roundMoney(orderTotals.reduce((acc, value) => acc + Number(value || 0), 0));
  const serviceFeeAmount = includeServiceFee ? roundMoney(subtotal * 0.1) : 0;
  return {
    subtotal,
    serviceFeeAmount,
    total: roundMoney(subtotal + serviceFeeAmount),
  };
}

function tableItemKey(orderId, index) {
  return `${orderId}:${index}`;
}

function nextPeopleShare(remainingSubtotal, unpaidShares) {
  const shares = Math.max(1, Math.floor(unpaidShares));
  const cents = Math.round(roundMoney(remainingSubtotal) * 100);
  if (shares === 1) return roundMoney(cents / 100);
  return roundMoney(Math.floor(cents / shares) / 100);
}

function sessionRemainingCharge(remainingSubtotal, includeServiceFee) {
  return computeTableSessionTotals([remainingSubtotal], includeServiceFee).total;
}

function allocateCustomPayment({ customAmount, remainingSubtotal, includeServiceFee }) {
  const chargeAmount = roundMoney(customAmount);
  const maxCharge = sessionRemainingCharge(remainingSubtotal, includeServiceFee);
  if (!(chargeAmount > 0) || chargeAmount - maxCharge > 0.001) return null;
  if (!includeServiceFee) {
    if (chargeAmount - remainingSubtotal > 0.001) return null;
    return { sliceSubtotal: chargeAmount, serviceFeeAmount: 0, chargeAmount };
  }
  const sliceSubtotal = Math.min(remainingSubtotal, roundMoney(chargeAmount / 1.1));
  return {
    sliceSubtotal,
    serviceFeeAmount: roundMoney(chargeAmount - sliceSubtotal),
    chargeAmount,
  };
}

function computeSliceCharge(input) {
  const remaining = roundMoney(input.remainingSubtotal);
  if (remaining <= 0) return null;

  if (input.mode === 'full') {
    const totals = computeTableSessionTotals([remaining], input.includeServiceFee);
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  if (input.mode === 'items') {
    const sliceSubtotal = roundMoney(input.selectedItemSubtotal || 0);
    if (sliceSubtotal <= 0 || sliceSubtotal - remaining > 0.001) return null;
    const totals = computeTableSessionTotals([sliceSubtotal], input.includeServiceFee);
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  if (input.mode === 'people') {
    const unpaid = Math.floor(input.unpaidPeopleShares || 0);
    if (unpaid < 1) return null;
    const sliceSubtotal = nextPeopleShare(remaining, unpaid);
    const totals = computeTableSessionTotals([sliceSubtotal], input.includeServiceFee);
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  return allocateCustomPayment({
    customAmount: Number(input.customAmount || 0),
    remainingSubtotal: remaining,
    includeServiceFee: input.includeServiceFee,
  });
}

function memberHasTablesOrPos(member, role) {
  const resolvedRole = String(role || member?.role || '');
  if (resolvedRole === 'admin' || resolvedRole === 'gestor') return true;
  const permissions = member?.permissions;
  if (Array.isArray(permissions) && permissions.length > 0) {
    return permissions.includes('tables') || permissions.includes('pos');
  }
  if (!Array.isArray(permissions) || permissions.length === 0) return true;
  return false;
}

function nowIsoDefault() {
  return new Date().toISOString();
}

function callerIp(request) {
  const ip = String(request.rawRequest?.ip || '').trim();
  return ip || '0.0.0.0';
}

function generateSaleCode() {
  const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `VD-${ymd}-${suffix}`;
}

function productUnitCost(product) {
  if (!product) return 0;
  if (typeof product.unitCost === 'number' && Number.isFinite(product.unitCost)) {
    return roundMoney(product.unitCost);
  }
  if (typeof product.costPrice === 'number' && product.costPrice > 0) {
    return roundMoney(product.costPrice);
  }
  return 0;
}

function assertSafeId(value, field) {
  const id = String(value || '').trim();
  if (!id || id.includes('/')) {
    throw new HttpsError('invalid-argument', `${field} is required`);
  }
  return id;
}

function buildItemMap(orders) {
  const items = new Map();
  orders.forEach((order) => {
    const lines = Array.isArray(order.items) ? order.items : [];
    lines.forEach((line, index) => {
      items.set(tableItemKey(order.id, index), {
        orderId: order.id,
        index,
        line,
      });
    });
  });
  return items;
}

function sumLineTotals(itemMap, keys) {
  let total = 0;
  keys.forEach((key) => {
    const entry = itemMap.get(key);
    if (entry) total += Number(entry.line?.lineTotal || 0);
  });
  return roundMoney(total);
}

function allocatedNonItemSubtotal(session) {
  if (typeof session.allocatedSubtotal === 'number' && Number.isFinite(session.allocatedSubtotal)) {
    return roundMoney(Math.max(0, session.allocatedSubtotal));
  }
  return 0;
}

function sessionMoneyState(session, itemMap) {
  const paidItemKeys = Array.isArray(session.paidItemKeys) ? session.paidItemKeys.map(String) : [];
  const paidKeySet = new Set(paidItemKeys);
  let orderSubtotal = 0;
  itemMap.forEach(({ line }) => {
    orderSubtotal += Number(line?.lineTotal || 0);
  });
  orderSubtotal = roundMoney(orderSubtotal);
  const paidItemsSubtotal = sumLineTotals(itemMap, paidItemKeys);
  const allocatedSubtotal = allocatedNonItemSubtotal(session);
  const remainingSubtotal = roundMoney(
    Math.max(0, orderSubtotal - paidItemsSubtotal - allocatedSubtotal)
  );
  const unpaidKeys = [];
  itemMap.forEach((_entry, key) => {
    if (!paidKeySet.has(key)) unpaidKeys.push(key);
  });
  return {
    paidItemKeys,
    paidKeySet,
    orderSubtotal,
    paidItemsSubtotal,
    allocatedSubtotal,
    remainingSubtotal,
    unpaidKeys,
    unpaidItemsSubtotal: sumLineTotals(itemMap, unpaidKeys),
    peopleSharesPaid: Number(session.peopleSharesPaid || 0),
  };
}

function assertOrdersBelongToSession(orders, sessionId, orderIds) {
  if (orders.length !== orderIds.length) {
    throw new HttpsError('failed-precondition', 'Session order is missing');
  }
  orders.forEach((order) => {
    if (String(order.tableSessionId || '') !== sessionId) {
      throw new HttpsError('invalid-argument', 'Order does not belong to this session');
    }
  });
}

function validateSplitPayload({ splitMode, request, session, money, itemMap }) {
  let selectedItemSubtotal = 0;
  let itemKeys = [];
  let peopleCount = 0;

  if (splitMode === 'people') {
    peopleCount = Number(request.data?.peopleCount);
    if (!Number.isInteger(peopleCount) || peopleCount < 2 || peopleCount > 20) {
      throw new HttpsError('invalid-argument', 'peopleCount must be between 2 and 20');
    }
    if (session.peopleSplitCount != null && Number(session.peopleSplitCount) !== peopleCount) {
      throw new HttpsError('invalid-argument', 'peopleCount does not match session');
    }
  }

  if (splitMode === 'items') {
    itemKeys = Array.isArray(request.data?.itemKeys) ? request.data.itemKeys.map(String) : [];
    if (itemKeys.length === 0) {
      throw new HttpsError('invalid-argument', 'itemKeys are required');
    }
    const unique = new Set();
    for (const key of itemKeys) {
      if (unique.has(key) || money.paidKeySet.has(key) || !itemMap.has(key)) {
        throw new HttpsError('invalid-argument', 'itemKeys are invalid');
      }
      unique.add(key);
      selectedItemSubtotal += Number(itemMap.get(key).line?.lineTotal || 0);
    }
    selectedItemSubtotal = roundMoney(selectedItemSubtotal);
  }

  if (splitMode === 'custom') {
    const customAmount = Number(request.data?.customAmount);
    if (!Number.isFinite(customAmount)) {
      throw new HttpsError('invalid-argument', 'customAmount is required');
    }
  }

  const unpaidPeopleShares =
    (Number(session.peopleSplitCount) || peopleCount) - money.peopleSharesPaid;

  return { selectedItemSubtotal, itemKeys, peopleCount, unpaidPeopleShares };
}

function syntheticSaleItem(productName, sliceSubtotal) {
  return {
    productId: '',
    productName,
    productSku: '',
    unit: 'un',
    qty: 1,
    unitPrice: sliceSubtotal,
    unitCost: 0,
    lineTotal: sliceSubtotal,
  };
}

function lineSaleItem(line, productCosts) {
  const productId = String(line.productId || '');
  return {
    productId,
    productName: String(line.productName || ''),
    productSku: String(line.productSku || ''),
    unit: String(line.unit || 'un'),
    qty: Number(line.qty || 0),
    unitPrice: roundMoney(line.unitPrice),
    unitCost: productCosts.get(productId) || 0,
    lineTotal: roundMoney(line.lineTotal),
  };
}

function chargedKeysForMode(splitMode, itemKeys, unpaidKeys) {
  if (splitMode === 'full') return unpaidKeys;
  if (splitMode === 'items') return itemKeys;
  return [];
}

function buildSaleItems({ splitMode, slice, money, itemMap, chargedKeys, productCosts }) {
  if (splitMode === 'people') {
    return [syntheticSaleItem('Parcela mesa', slice.sliceSubtotal)];
  }
  if (splitMode === 'custom') {
    return [syntheticSaleItem('Valor informado', slice.sliceSubtotal)];
  }
  if (splitMode === 'full') {
    const linesMatchRemaining = Math.abs(money.unpaidItemsSubtotal - slice.sliceSubtotal) <= 0.001;
    if (!linesMatchRemaining) {
      return [syntheticSaleItem('Restante mesa', slice.sliceSubtotal)];
    }
  }
  return chargedKeys.map((key) => lineSaleItem(itemMap.get(key).line || {}, productCosts));
}

async function defaultEnqueueNfce(enterpriseId, saleId) {
  const { getFirestore } = require('firebase-admin/firestore');
  const db = getFirestore();
  const snap = await db.doc(`enterprises/${enterpriseId}`).get();
  const enterprise = snap.exists ? snap.data() || {} : {};
  if (enterprise.nfceEnabled !== true) return;
  const nfceService = require('./fiscal/nfce-service');
  await nfceService.issueSaleNfceForEnterprise(db, { enterpriseId, saleId });
}

function createTableSettlementHandlers({
  db,
  nowIso = nowIsoDefault,
  enqueueNfce = defaultEnqueueNfce,
}) {
  async function assertRateLimit(request) {
    const uid = String(request.auth.uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const ip = callerIp(request).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200);
    const windowId = Math.floor(Date.now() / RATE_WINDOW_MS);
    const ref = db.doc(`tableSettlementRateLimits/${uid}_${ip}_${windowId}`);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const count = Number(snap.data()?.count || 0) + 1;
      if (count > RATE_LIMIT_MAX) {
        throw new HttpsError('resource-exhausted', 'Muitas tentativas. Aguarde e tente de novo.');
      }
      tx.set(ref, { count, uid, ip, updatedAt: nowIso() }, { merge: true });
    });
  }

  async function findOpenCashSession(enterpriseId) {
    const snap = await db
      .collection(`enterprises/${enterpriseId}/cashSessions`)
      .where('status', '==', 'open')
      .get();
    const open = snap.docs
      .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }))
      .sort((a, b) => String(b.openedAt || '').localeCompare(String(a.openedAt || '')));
    return open[0] || null;
  }

  async function loadSessionOrders(enterpriseId, sessionId, orderIds) {
    const orders = [];
    for (const orderId of orderIds) {
      const snap = await db.doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`).get();
      if (!snap.exists) {
        throw new HttpsError('failed-precondition', 'Session order is missing');
      }
      orders.push({ id: orderId, ...(snap.data() || {}) });
    }
    assertOrdersBelongToSession(orders, sessionId, orderIds);
    return orders;
  }

  async function loadSessionOrdersInTx(tx, enterpriseId, sessionId, orderIds) {
    const orders = [];
    for (const orderId of orderIds) {
      const snap = await tx.get(db.doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`));
      if (!snap.exists) {
        throw new HttpsError('failed-precondition', 'Session order is missing');
      }
      orders.push({ id: orderId, ...(snap.data() || {}) });
    }
    assertOrdersBelongToSession(orders, sessionId, orderIds);
    return orders;
  }

  async function loadProductCostsInTx(tx, enterpriseId, productIds) {
    const costs = new Map();
    for (const productId of productIds) {
      if (!productId || costs.has(productId)) continue;
      const snap = await tx.get(db.doc(`enterprises/${enterpriseId}/products/${productId}`));
      costs.set(productId, productUnitCost(snap.exists ? snap.data() || {} : null));
    }
    return costs;
  }

  const handlers = {};

  handlers.settleTableSessionPayment = async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Authentication required');
    }

    await assertRateLimit(request);

    const enterpriseId = assertSafeId(request.data?.enterpriseId, 'enterpriseId');
    const sessionId = assertSafeId(request.data?.sessionId, 'sessionId');
    const splitMode = String(request.data?.splitMode || '');
    const paymentMethod = String(request.data?.paymentMethod || '');
    const includeServiceFee = request.data?.includeServiceFee === true;

    if (!SPLIT_MODES.has(splitMode)) {
      throw new HttpsError('invalid-argument', 'splitMode is invalid');
    }
    if (!PAYMENT_METHODS.has(paymentMethod)) {
      throw new HttpsError('invalid-argument', 'paymentMethod is invalid');
    }

    const isPlatformAdmin = request.auth.token?.platformAdmin === true;
    const tokenEnterpriseId = String(request.auth.token?.enterpriseId || '');
    if (!isPlatformAdmin && tokenEnterpriseId !== enterpriseId) {
      throw new HttpsError('permission-denied', 'Enterprise mismatch');
    }

    const memberSnap = await db.doc(`enterprises/${enterpriseId}/members/${request.auth.uid}`).get();
    if (!memberSnap.exists) {
      throw new HttpsError('permission-denied', 'Member cannot settle table payments');
    }
    const member = memberSnap.data() || {};
    if (member.active === false) {
      throw new HttpsError('permission-denied', 'Member cannot settle table payments');
    }
    const role = String(member.role || request.auth.token?.role || '');
    if (!isPlatformAdmin && !memberHasTablesOrPos(member, role)) {
      throw new HttpsError('permission-denied', 'Member cannot settle table payments');
    }

    const openCash = await findOpenCashSession(enterpriseId);
    if (!openCash) {
      throw new HttpsError('failed-precondition', 'Abra o caixa antes de encerrar a comanda.');
    }

    const sessionRef = db.doc(`enterprises/${enterpriseId}/tableSessions/${sessionId}`);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) {
      throw new HttpsError('failed-precondition', 'Table session is not open');
    }
    const session = sessionSnap.data() || {};
    if (session.status !== 'open') {
      throw new HttpsError('failed-precondition', 'Table session is not open');
    }

    const orderIds = Array.isArray(session.orderIds) ? session.orderIds.map(String) : [];
    const orders = await loadSessionOrders(enterpriseId, sessionId, orderIds);
    const itemMap = buildItemMap(orders);
    const money = sessionMoneyState(session, itemMap);
    validateSplitPayload({ splitMode, request, session, money, itemMap });

    const expectedUpdatedAt = session.updatedAt;
    const cashRef = db.doc(`enterprises/${enterpriseId}/cashSessions/${openCash.id}`);
    const saleRef = db.collection(`enterprises/${enterpriseId}/sales`).doc();
    const stamp = nowIso();

    const result = await db.runTransaction(async (tx) => {
      const cashSnap = await tx.get(cashRef);
      const cash = cashSnap.exists ? cashSnap.data() || {} : null;
      if (!cash || cash.status !== 'open') {
        throw new HttpsError('failed-precondition', 'Abra o caixa antes de encerrar a comanda.');
      }

      const freshSnap = await tx.get(sessionRef);
      if (!freshSnap.exists) {
        throw new HttpsError('failed-precondition', 'Table session is not open');
      }
      const fresh = freshSnap.data() || {};
      if (fresh.status !== 'open' || fresh.updatedAt !== expectedUpdatedAt) {
        throw new HttpsError('aborted', 'Table session changed');
      }

      const freshOrderIds = Array.isArray(fresh.orderIds) ? fresh.orderIds.map(String) : [];
      const freshOrders = await loadSessionOrdersInTx(tx, enterpriseId, sessionId, freshOrderIds);
      const freshItemMap = buildItemMap(freshOrders);
      const freshMoney = sessionMoneyState(fresh, freshItemMap);
      const validated = validateSplitPayload({
        splitMode,
        request,
        session: fresh,
        money: freshMoney,
        itemMap: freshItemMap,
      });

      const slice = computeSliceCharge({
        mode: splitMode,
        remainingSubtotal: freshMoney.remainingSubtotal,
        includeServiceFee,
        selectedItemSubtotal: validated.selectedItemSubtotal,
        unpaidPeopleShares: validated.unpaidPeopleShares,
        customAmount: request.data?.customAmount,
      });
      if (!slice) {
        throw new HttpsError('invalid-argument', 'Payment slice is invalid');
      }

      const tableId = String(fresh.tableId || '');
      const tableNumber = String(fresh.tableNumber || '');
      const chargedKeys = chargedKeysForMode(splitMode, validated.itemKeys, freshMoney.unpaidKeys);
      const needsOriginalLines =
        (splitMode === 'full' &&
          Math.abs(freshMoney.unpaidItemsSubtotal - slice.sliceSubtotal) <= 0.001) ||
        splitMode === 'items';
      const chargedProductIds = needsOriginalLines
        ? chargedKeys.map((key) => String(freshItemMap.get(key)?.line?.productId || '')).filter(Boolean)
        : [];
      const productCosts = await loadProductCostsInTx(tx, enterpriseId, chargedProductIds);
      const saleItems = buildSaleItems({
        splitMode,
        slice,
        money: freshMoney,
        itemMap: freshItemMap,
        chargedKeys,
        productCosts,
      });

      const nextRemaining = roundMoney(freshMoney.remainingSubtotal - slice.sliceSubtotal);
      const sessionClosed = nextRemaining === 0;
      const tableRef = tableId ? db.doc(`enterprises/${enterpriseId}/tables/${tableId}`) : null;
      const tableSnap = tableRef ? await tx.get(tableRef) : null;
      const otherOpen = [];
      if (sessionClosed && tableId) {
        const openSnap = await tx.get(
          db.collection(`enterprises/${enterpriseId}/tableSessions`).where('status', '==', 'open')
        );
        openSnap.docs.forEach((docSnap) => {
          const other = docSnap.data() || {};
          if (docSnap.id !== sessionId && other.tableId === tableId) {
            otherOpen.push({ id: docSnap.id, ...other });
          }
        });
      }

      const totalCost = roundMoney(
        saleItems.reduce((acc, item) => acc + Number(item.unitCost || 0) * Number(item.qty || 0), 0)
      );
      const sellerName = String(member.displayName || member.name || request.auth.uid);
      const customerName = fresh.customerName
        ? `Mesa ${tableNumber} · ${fresh.customerName}`
        : `Mesa ${tableNumber}`;
      const notes = includeServiceFee
        ? `Mesa ${tableNumber}${fresh.customerName ? ` (${fresh.customerName})` : ''} · Garçom: ${sellerName} · Taxa de serviço 10% (${slice.serviceFeeAmount.toFixed(2)})`
        : `Mesa ${tableNumber}${fresh.customerName ? ` (${fresh.customerName})` : ''} · Garçom: ${sellerName}`;

      const salePayload = {
        code: generateSaleCode(),
        customerName,
        customerPhone: fresh.customerPhone || '',
        sellerUid: request.auth.uid,
        items: saleItems,
        subtotal: slice.sliceSubtotal,
        discountAmount: 0,
        discountPercent: 0,
        deliveryFee: slice.serviceFeeAmount,
        total: slice.chargeAmount,
        totalCost,
        grossProfit: roundMoney(slice.chargeAmount - totalCost),
        payments: [{ method: paymentMethod, amount: slice.chargeAmount }],
        paidAmount: slice.chargeAmount,
        changeAmount: 0,
        deliveryType: 'pickup',
        notes,
        channel: 'table',
        tableId,
        tableNumber,
        tableSessionId: sessionId,
        cashSessionId: openCash.id,
        status: 'completed',
        createdAt: stamp,
        updatedAt: stamp,
      };
      if (request.auth.token?.email) {
        salePayload.sellerEmail = request.auth.token.email;
      }
      tx.set(saleRef, salePayload);

      const prevSaleIds = Array.isArray(fresh.saleIds)
        ? fresh.saleIds.map(String)
        : fresh.saleId
          ? [String(fresh.saleId)]
          : [];
      const nextAmountPaid = roundMoney(Number(fresh.amountPaid || 0) + slice.chargeAmount);
      const nextAllocated =
        splitMode === 'people' || splitMode === 'custom'
          ? roundMoney(freshMoney.allocatedSubtotal + slice.sliceSubtotal)
          : freshMoney.allocatedSubtotal;
      const sessionPatch = {
        amountPaid: nextAmountPaid,
        remainingSubtotal: sessionClosed ? 0 : nextRemaining,
        allocatedSubtotal: sessionClosed ? 0 : nextAllocated,
        saleIds: [...prevSaleIds, saleRef.id],
        saleId: saleRef.id,
        cashSessionId: openCash.id,
        updatedAt: stamp,
      };
      if (splitMode === 'items') {
        sessionPatch.paidItemKeys = [...freshMoney.paidItemKeys, ...validated.itemKeys];
      }
      if (splitMode === 'people') {
        sessionPatch.peopleSplitCount = Number(fresh.peopleSplitCount) || validated.peopleCount;
        sessionPatch.peopleSharesPaid = freshMoney.peopleSharesPaid + 1;
      }
      if (sessionClosed) {
        sessionPatch.status = 'closed';
        sessionPatch.total = nextAmountPaid;
        sessionPatch.subtotal = roundMoney(fresh.subtotal || freshMoney.orderSubtotal);
        sessionPatch.closedAt = stamp;
        sessionPatch.serviceFeePercent = includeServiceFee ? 10 : 0;
        sessionPatch.serviceFeeAmount = slice.serviceFeeAmount;
      }
      tx.update(sessionRef, sessionPatch);

      if (sessionClosed) {
        freshOrderIds.forEach((orderId) => {
          tx.update(db.doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`), {
            fulfillmentStatus: 'delivered',
            saleId: saleRef.id,
            cashSessionId: openCash.id,
            deliveredAt: stamp,
            updatedAt: stamp,
          });
        });
        if (tableRef && tableSnap?.exists) {
          const nextSession = otherOpen[0];
          if (nextSession) {
            tx.update(tableRef, {
              status: 'occupied',
              activeSessionId: nextSession.id,
              customerName: nextSession.customerName || '',
              customerPhone: nextSession.customerPhone || '',
              waiterUid: nextSession.waiterUid || '',
              waiterName: nextSession.waiterName || '',
              updatedAt: stamp,
            });
          } else {
            tx.update(tableRef, {
              status: 'available',
              activeSessionId: '',
              waiterUid: '',
              waiterName: '',
              customerName: '',
              customerPhone: '',
              updatedAt: stamp,
            });
          }
        }
      }

      return {
        saleId: saleRef.id,
        remainingSubtotal: sessionClosed ? 0 : nextRemaining,
        remainingAmount: sessionRemainingCharge(sessionClosed ? 0 : nextRemaining, includeServiceFee),
        sessionClosed,
      };
    });

    try {
      await enqueueNfce(enterpriseId, result.saleId);
    } catch {
      // Sale already persisted; NFC-e can retry later
    }

    return result;
  };

  return handlers;
}

let cachedDefaultHandlers = null;

function defaultHandlers() {
  if (!cachedDefaultHandlers) {
    const { getFirestore } = require('firebase-admin/firestore');
    cachedDefaultHandlers = createTableSettlementHandlers({
      db: getFirestore(),
      nowIso: nowIsoDefault,
      enqueueNfce: defaultEnqueueNfce,
    });
  }
  return cachedDefaultHandlers;
}

const handlers = {
  settleTableSessionPayment: (request) => defaultHandlers().settleTableSessionPayment(request),
};

module.exports = {
  roundMoney,
  tableItemKey,
  nextPeopleShare,
  sessionRemainingCharge,
  allocateCustomPayment,
  computeSliceCharge,
  memberHasTablesOrPos,
  createTableSettlementHandlers,
  handlers,
};
