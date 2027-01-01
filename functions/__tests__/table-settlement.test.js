const test = require('node:test');
const assert = require('node:assert/strict');

const { createTableSettlementHandlers } = require('../table-settlement');

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function memoryDb(seed = {}) {
  const docs = new Map(
    Object.entries(seed).map(([path, data]) => [path, clone(data)])
  );
  let autoId = 0;

  function snapshot(path) {
    const data = docs.get(path);
    return {
      exists: Boolean(data),
      id: path.split('/').pop(),
      data: () => (data ? clone(data) : undefined),
    };
  }

  function applySet(path, value, options) {
    const prev = options?.merge ? docs.get(path) || {} : {};
    docs.set(path, { ...prev, ...clone(value) });
  }

  function applyUpdate(path, value) {
    const prev = docs.get(path);
    if (!prev) {
      const err = new Error(`No document to update: ${path}`);
      err.code = 'not-found';
      throw err;
    }
    docs.set(path, { ...prev, ...clone(value) });
  }

  function makeRef(path) {
    return {
      path,
      id: path.split('/').pop(),
      async get() {
        return snapshot(path);
      },
      async set(value, options) {
        applySet(path, value, options);
      },
      async update(value) {
        applyUpdate(path, value);
      },
    };
  }

  function collection(path) {
    const filters = [];
    const api = {
      where(field, op, value) {
        filters.push({ field, op, value });
        return api;
      },
      async get() {
        const prefix = `${path}/`;
        const matched = [];
        for (const [docPath, data] of docs.entries()) {
          if (!docPath.startsWith(prefix)) continue;
          const rest = docPath.slice(prefix.length);
          if (!rest || rest.includes('/')) continue;
          const ok = filters.every(({ field, op, value: expected }) => {
            if (op === '==') return data[field] === expected;
            return false;
          });
          if (!ok) continue;
          matched.push({
            id: rest,
            ref: makeRef(docPath),
            exists: true,
            data: () => clone(data),
          });
        }
        return { docs: matched, empty: matched.length === 0, size: matched.length };
      },
      doc(id) {
        const docId = id || `auto-${++autoId}`;
        return makeRef(`${path}/${docId}`);
      },
    };
    return api;
  }

  async function queryGet(query) {
    if (query && typeof query.get === 'function' && typeof query.path !== 'string') {
      return query.get();
    }
    return snapshot(query.path);
  }

  return {
    docs,
    doc(path) {
      return makeRef(path);
    },
    collection,
    async runTransaction(fn) {
      const tx = {
        async get(refOrQuery) {
          return queryGet(refOrQuery);
        },
        set(ref, value, options) {
          applySet(ref.path, value, options);
        },
        update(ref, value) {
          applyUpdate(ref.path, value);
        },
      };
      return fn(tx);
    },
  };
}

function baseSeed(overrides = {}) {
  return {
    'enterprises/loja-1/members/wait-1': { role: 'operador', permissions: ['tables'] },
    'enterprises/loja-1/cashSessions/cash-1': {
      status: 'open',
      openedAt: '2027-01-01T10:00:00.000Z',
    },
    'enterprises/loja-1/tableSessions/sess-1': {
      tableId: 'tbl-1',
      tableNumber: '01',
      status: 'open',
      orderIds: ['ord-1'],
      subtotal: 10,
      total: 10,
    },
    'enterprises/loja-1/onlineOrders/ord-1': {
      tableSessionId: 'sess-1',
      items: [
        {
          productId: 'p1',
          productName: 'Açaí',
          productSku: 'A1',
          unit: 'un',
          qty: 1,
          unitPrice: 10,
          lineTotal: 10,
        },
      ],
      total: 10,
    },
    'enterprises/loja-1/tables/tbl-1': {
      number: '01',
      status: 'occupied',
      activeSessionId: 'sess-1',
    },
    'enterprises/loja-1/products/p1': { unitCost: 4 },
    ...overrides,
  };
}

function waiterRequest(data, overrides = {}) {
  return {
    auth: { uid: 'wait-1', token: { enterpriseId: 'loja-1', role: 'operador' } },
    data,
    rawRequest: { ip: '1.1.1.1', headers: {} },
    ...overrides,
  };
}

function makeHandlers(db) {
  return createTableSettlementHandlers({
    db,
    nowIso: () => '2027-01-01T12:00:00.000Z',
    enqueueNfce: async () => {},
  });
}

function saleById(db, saleId) {
  return db.docs.get(`enterprises/loja-1/sales/${saleId}`);
}

test('unauthenticated settle is rejected', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment({
        data: {
          enterpriseId: 'loja-1',
          sessionId: 'sess-1',
          splitMode: 'full',
          paymentMethod: 'cash',
          includeServiceFee: true,
        },
        rawRequest: { ip: '1.1.1.1', headers: {} },
      }),
    (err) => err.code === 'unauthenticated'
  );
});

test('token from another enterprise is permission-denied', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest(
          {
            enterpriseId: 'loja-1',
            sessionId: 'sess-1',
            splitMode: 'full',
            paymentMethod: 'cash',
            includeServiceFee: true,
          },
          { auth: { uid: 'wait-1', token: { enterpriseId: 'loja-2', role: 'operador' } } }
        )
      ),
    (err) => err.code === 'permission-denied'
  );
});

test('operador without tables or pos is permission-denied', async () => {
  const db = memoryDb(
    baseSeed({
      'enterprises/loja-1/members/wait-1': { role: 'operador', permissions: ['customers'] },
    })
  );
  const handlers = makeHandlers(db);
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest({
          enterpriseId: 'loja-1',
          sessionId: 'sess-1',
          splitMode: 'full',
          paymentMethod: 'cash',
          includeServiceFee: true,
        })
      ),
    (err) => err.code === 'permission-denied'
  );
});

test('closed cash is failed-precondition', async () => {
  const seed = baseSeed();
  delete seed['enterprises/loja-1/cashSessions/cash-1'];
  const db = memoryDb(seed);
  const handlers = makeHandlers(db);
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest({
          enterpriseId: 'loja-1',
          sessionId: 'sess-1',
          splitMode: 'full',
          paymentMethod: 'cash',
          includeServiceFee: true,
        })
      ),
    (err) => err.code === 'failed-precondition'
  );
});

test('full split with fee closes session and frees table', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  const result = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'full',
      paymentMethod: 'cash',
      includeServiceFee: true,
    })
  );
  assert.equal(result.sessionClosed, true);
  assert.equal(result.remainingSubtotal, 0);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'closed');
  assert.equal(db.docs.get('enterprises/loja-1/tables/tbl-1').status, 'available');
  assert.equal(saleById(db, result.saleId).total, 11);
  assert.equal(saleById(db, result.saleId).channel, 'table');
  assert.deepEqual(saleById(db, result.saleId).payments, [{ method: 'cash', amount: 11 }]);
});

test('custom 4 without fee leaves session open with remaining 6', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  const result = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'custom',
      paymentMethod: 'pix',
      includeServiceFee: false,
      customAmount: 4,
    })
  );
  assert.equal(result.sessionClosed, false);
  assert.equal(result.remainingSubtotal, 6);
  assert.equal(saleById(db, result.saleId).total, 4);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'open');
  assert.equal(db.docs.get('enterprises/loja-1/tables/tbl-1').status, 'occupied');
});

test('custom 4 then 4 then 2 closes the session', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  const first = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'custom',
      paymentMethod: 'cash',
      includeServiceFee: false,
      customAmount: 4,
    })
  );
  assert.equal(first.remainingSubtotal, 6);
  const second = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'custom',
      paymentMethod: 'cash',
      includeServiceFee: false,
      customAmount: 4,
    })
  );
  assert.equal(second.sessionClosed, false);
  assert.equal(second.remainingSubtotal, 2);
  const third = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'custom',
      paymentMethod: 'cash',
      includeServiceFee: false,
      customAmount: 2,
    })
  );
  assert.equal(third.sessionClosed, true);
  assert.equal(third.remainingSubtotal, 0);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'closed');
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').amountPaid, 10);
});

test('paid item key cannot be charged again', async () => {
  const db = memoryDb(
    baseSeed({
      'enterprises/loja-1/tableSessions/sess-1': {
        tableId: 'tbl-1',
        tableNumber: '01',
        status: 'open',
        orderIds: ['ord-1'],
        subtotal: 10,
        total: 10,
      },
      'enterprises/loja-1/onlineOrders/ord-1': {
        tableSessionId: 'sess-1',
        items: [
          {
            productId: 'p1',
            productName: 'Açaí',
            productSku: 'A1',
            unit: 'un',
            qty: 1,
            unitPrice: 5,
            lineTotal: 5,
          },
          {
            productId: 'p1',
            productName: 'Açaí',
            productSku: 'A1',
            unit: 'un',
            qty: 1,
            unitPrice: 5,
            lineTotal: 5,
          },
        ],
        total: 10,
      },
    })
  );
  const handlers = makeHandlers(db);
  const first = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'items',
      paymentMethod: 'cash',
      includeServiceFee: false,
      itemKeys: ['ord-1:0'],
    })
  );
  assert.equal(first.sessionClosed, false);
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest({
          enterpriseId: 'loja-1',
          sessionId: 'sess-1',
          splitMode: 'items',
          paymentMethod: 'cash',
          includeServiceFee: false,
          itemKeys: ['ord-1:0'],
        })
      ),
    (err) => err.code === 'invalid-argument'
  );
});

test('custom amount above remaining is invalid-argument', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest({
          enterpriseId: 'loja-1',
          sessionId: 'sess-1',
          splitMode: 'custom',
          paymentMethod: 'cash',
          includeServiceFee: false,
          customAmount: 99,
        })
      ),
    (err) => err.code === 'invalid-argument'
  );
});

test('closing one of two open sessions leaves table occupied', async () => {
  const db = memoryDb(
    baseSeed({
      'enterprises/loja-1/tableSessions/sess-2': {
        tableId: 'tbl-1',
        tableNumber: '01',
        status: 'open',
        orderIds: ['ord-2'],
        subtotal: 5,
        total: 5,
      },
      'enterprises/loja-1/onlineOrders/ord-2': {
        tableSessionId: 'sess-2',
        items: [
          {
            productId: 'p1',
            productName: 'Açaí',
            productSku: 'A1',
            unit: 'un',
            qty: 1,
            unitPrice: 5,
            lineTotal: 5,
          },
        ],
        total: 5,
      },
    })
  );
  const handlers = makeHandlers(db);
  const result = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'full',
      paymentMethod: 'cash',
      includeServiceFee: false,
    })
  );
  assert.equal(result.sessionClosed, true);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'closed');
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-2').status, 'open');
  assert.equal(db.docs.get('enterprises/loja-1/tables/tbl-1').status, 'occupied');
});

function appendOrder(db, { orderId, lineTotal, productId = 'p1' }) {
  const session = db.docs.get('enterprises/loja-1/tableSessions/sess-1');
  db.docs.set(`enterprises/loja-1/onlineOrders/${orderId}`, {
    tableSessionId: 'sess-1',
    items: [
      {
        productId,
        productName: 'Açaí',
        productSku: 'A1',
        unit: 'un',
        qty: 1,
        unitPrice: lineTotal,
        lineTotal,
      },
    ],
    total: lineTotal,
  });
  db.docs.set('enterprises/loja-1/tableSessions/sess-1', {
    ...session,
    orderIds: [...(session.orderIds || []), orderId],
    subtotal: Number(session.subtotal || 0) + lineTotal,
    total: Number(session.total || 0) + lineTotal,
  });
}

function armSettlementHook(db, mutate) {
  const original = db.runTransaction.bind(db);
  let calls = 0;
  db.runTransaction = async (fn) => {
    calls += 1;
    if (calls === 2) mutate();
    return original(fn);
  };
}

test('full close after custom and a new order charges recomputed remaining 11', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  const first = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'custom',
      paymentMethod: 'cash',
      includeServiceFee: false,
      customAmount: 4,
    })
  );
  assert.equal(first.remainingSubtotal, 6);
  appendOrder(db, { orderId: 'ord-2', lineTotal: 5 });

  const result = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'full',
      paymentMethod: 'cash',
      includeServiceFee: false,
    })
  );
  assert.equal(result.sessionClosed, true);
  assert.equal(result.remainingSubtotal, 0);
  assert.equal(saleById(db, result.saleId).subtotal, 11);
  assert.equal(saleById(db, result.saleId).total, 11);
  assert.equal(db.docs.get('enterprises/loja-1/onlineOrders/ord-1').fulfillmentStatus, 'delivered');
  assert.equal(db.docs.get('enterprises/loja-1/onlineOrders/ord-2').fulfillmentStatus, 'delivered');
});

test('new order after custom keeps session open until remaining is actually zero', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'custom',
      paymentMethod: 'cash',
      includeServiceFee: false,
      customAmount: 4,
    })
  );
  appendOrder(db, { orderId: 'ord-2', lineTotal: 5 });
  const partial = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'custom',
      paymentMethod: 'cash',
      includeServiceFee: false,
      customAmount: 6,
    })
  );
  assert.equal(partial.sessionClosed, false);
  assert.equal(partial.remainingSubtotal, 5);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'open');
  assert.notEqual(
    db.docs.get('enterprises/loja-1/onlineOrders/ord-2').fulfillmentStatus,
    'delivered'
  );
});

test('full after custom writes sale lines that match the remaining charge', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'custom',
      paymentMethod: 'cash',
      includeServiceFee: false,
      customAmount: 4,
    })
  );
  const result = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'full',
      paymentMethod: 'pix',
      includeServiceFee: false,
    })
  );
  const sale = saleById(db, result.saleId);
  const itemsSubtotal = (sale.items || []).reduce((acc, item) => acc + Number(item.lineTotal || 0), 0);
  assert.equal(sale.subtotal, 6);
  assert.equal(sale.total, 6);
  assert.equal(itemsSubtotal, 6);
  assert.notEqual(sale.items[0]?.lineTotal, 10);
});

test('order on session whose tableSessionId is another session is refused', async () => {
  const db = memoryDb(
    baseSeed({
      'enterprises/loja-1/onlineOrders/ord-1': {
        tableSessionId: 'sess-other',
        items: [
          {
            productId: 'p1',
            productName: 'Açaí',
            productSku: 'A1',
            unit: 'un',
            qty: 1,
            unitPrice: 10,
            lineTotal: 10,
          },
        ],
        total: 10,
      },
    })
  );
  const handlers = makeHandlers(db);
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest({
          enterpriseId: 'loja-1',
          sessionId: 'sess-1',
          splitMode: 'full',
          paymentMethod: 'cash',
          includeServiceFee: false,
        })
      ),
    (err) => err.code === 'invalid-argument' || err.code === 'failed-precondition'
  );
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'open');
});

test('other open session created before close keeps table occupied', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  armSettlementHook(db, () => {
    db.docs.set('enterprises/loja-1/tableSessions/sess-2', {
      tableId: 'tbl-1',
      tableNumber: '01',
      status: 'open',
      orderIds: ['ord-2'],
      subtotal: 5,
      total: 5,
    });
  });
  const result = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'full',
      paymentMethod: 'cash',
      includeServiceFee: false,
    })
  );
  assert.equal(result.sessionClosed, true);
  assert.equal(db.docs.get('enterprises/loja-1/tables/tbl-1').status, 'occupied');
  assert.equal(db.docs.get('enterprises/loja-1/tables/tbl-1').activeSessionId, 'sess-2');
});

test('slice is recomputed inside the transaction after a new order is appended', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  armSettlementHook(db, () => {
    appendOrder(db, { orderId: 'ord-2', lineTotal: 5 });
  });
  const result = await handlers.settleTableSessionPayment(
    waiterRequest({
      enterpriseId: 'loja-1',
      sessionId: 'sess-1',
      splitMode: 'full',
      paymentMethod: 'cash',
      includeServiceFee: false,
    })
  );
  assert.equal(result.sessionClosed, true);
  assert.equal(saleById(db, result.saleId).total, 15);
  assert.equal(db.docs.get('enterprises/loja-1/onlineOrders/ord-2').fulfillmentStatus, 'delivered');
});

test('cash closed during the transaction is failed-precondition', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  armSettlementHook(db, () => {
    db.docs.set('enterprises/loja-1/cashSessions/cash-1', {
      status: 'closed',
      openedAt: '2027-01-01T10:00:00.000Z',
    });
  });
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest({
          enterpriseId: 'loja-1',
          sessionId: 'sess-1',
          splitMode: 'full',
          paymentMethod: 'cash',
          includeServiceFee: false,
        })
      ),
    (err) => err.code === 'failed-precondition'
  );
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'open');
});

test('31st settle call in the same uid and IP window is resource-exhausted', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  const payload = {
    enterpriseId: 'loja-1',
    sessionId: 'sess-1',
    splitMode: 'full',
    paymentMethod: 'cash',
    includeServiceFee: false,
  };
  for (let i = 0; i < 30; i += 1) {
    try {
      await handlers.settleTableSessionPayment(waiterRequest(payload));
    } catch (err) {
      if (err.code === 'resource-exhausted') throw err;
    }
  }
  await assert.rejects(
    () => handlers.settleTableSessionPayment(waiterRequest(payload)),
    (err) =>
      err.code === 'resource-exhausted' &&
      err.message === 'Muitas tentativas. Aguarde e tente de novo.'
  );
});

test('people split of 10.00 across 3 charges 3.33 then 3.33 then 3.34 and locks peopleCount', async () => {
  const db = memoryDb(baseSeed());
  const handlers = makeHandlers(db);
  const peoplePayload = {
    enterpriseId: 'loja-1',
    sessionId: 'sess-1',
    splitMode: 'people',
    paymentMethod: 'cash',
    includeServiceFee: false,
    peopleCount: 3,
  };

  const first = await handlers.settleTableSessionPayment(waiterRequest(peoplePayload));
  assert.equal(first.sessionClosed, false);
  assert.equal(saleById(db, first.saleId).total, 3.33);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').peopleSplitCount, 3);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').peopleSharesPaid, 1);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'open');

  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest({
          ...peoplePayload,
          peopleCount: 4,
        })
      ),
    (err) => err.code === 'invalid-argument'
  );

  const second = await handlers.settleTableSessionPayment(waiterRequest(peoplePayload));
  assert.equal(second.sessionClosed, false);
  assert.equal(saleById(db, second.saleId).total, 3.33);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').peopleSharesPaid, 2);

  const third = await handlers.settleTableSessionPayment(waiterRequest(peoplePayload));
  assert.equal(third.sessionClosed, true);
  assert.equal(third.remainingSubtotal, 0);
  assert.equal(saleById(db, third.saleId).total, 3.34);
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'closed');
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').amountPaid, 10);
  assert.equal(db.docs.get('enterprises/loja-1/tables/tbl-1').status, 'available');
});

test('stale session updatedAt is aborted and leaves the session open', async () => {
  const db = memoryDb(
    baseSeed({
      'enterprises/loja-1/tableSessions/sess-1': {
        tableId: 'tbl-1',
        tableNumber: '01',
        status: 'open',
        orderIds: ['ord-1'],
        subtotal: 10,
        total: 10,
        updatedAt: '2027-01-01T11:00:00.000Z',
      },
    })
  );
  const handlers = makeHandlers(db);
  armSettlementHook(db, () => {
    const session = db.docs.get('enterprises/loja-1/tableSessions/sess-1');
    db.docs.set('enterprises/loja-1/tableSessions/sess-1', {
      ...session,
      updatedAt: '2027-01-01T11:05:00.000Z',
    });
  });
  await assert.rejects(
    () =>
      handlers.settleTableSessionPayment(
        waiterRequest({
          enterpriseId: 'loja-1',
          sessionId: 'sess-1',
          splitMode: 'full',
          paymentMethod: 'cash',
          includeServiceFee: false,
        })
      ),
    (err) => err.code === 'aborted'
  );
  assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'open');
  assert.equal(db.docs.get('enterprises/loja-1/tables/tbl-1').status, 'occupied');
});
