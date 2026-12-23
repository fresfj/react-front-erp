const test = require('node:test');
const assert = require('node:assert/strict');

// ----------------------------------------------------------------------
// In-memory Firestore (installed before the modules under test are loaded)
// ----------------------------------------------------------------------

const store = new Map();
let autoId = 0;
let txQueue = Promise.resolve();
let failCreateWith = null;
let failAfterCreateWith = null;

function assertNoUndefined(value, path) {
  if (value === undefined) throw new Error(`undefined value at ${path}`);
  if (value && typeof value === 'object' && typeof value.toMillis !== 'function') {
    Object.entries(value).forEach(([key, child]) => assertNoUndefined(child, `${path}.${key}`));
  }
}

function write(path, data) {
  assertNoUndefined(data, path);
  store.set(path, { ...data });
}

function snapOf(path) {
  return {
    id: path.split('/').pop(),
    ref: docRef(path),
    exists: store.has(path),
    data: () => store.get(path),
  };
}

function docRef(path) {
  if (path.split('/').length % 2 !== 0) throw new Error(`Invalid document path: ${path}`);
  return {
    path,
    id: path.split('/').pop(),
    get: async () => snapOf(path),
    set: async (data) => write(path, data),
    update: async (data) => write(path, { ...store.get(path), ...data }),
    create: async (data) => {
      if (failCreateWith) throw failCreateWith;
      if (store.has(path)) throw new Error('ALREADY_EXISTS');
      write(path, data);
      if (failAfterCreateWith) throw failAfterCreateWith;
    },
  };
}

function matches(data, [field, op, value]) {
  return op === 'in' ? value.includes(data[field]) : data[field] === value;
}

function queryRef(path, filters = []) {
  return {
    where: (...filter) => queryRef(path, [...filters, filter]),
    orderBy: () => queryRef(path, filters),
    limit: () => queryRef(path, filters),
    doc: (id) => {
      if (!id) autoId += 1;
      return docRef(`${path}/${id || `auto${autoId}`}`);
    },
    get: async () => {
      const depth = path.split('/').length + 1;
      const docs = [...store.keys()]
        .filter((key) => key.startsWith(`${path}/`) && key.split('/').length === depth)
        .map(snapOf)
        .filter((snap) => filters.every((filter) => matches(snap.data(), filter)));
      return { docs, empty: docs.length === 0 };
    },
  };
}

const fakeDb = {
  settings: () => {},
  doc: docRef,
  collection: (path) => queryRef(path),
  batch: () => {
    const ops = [];
    return {
      set: (ref, data) => ops.push(() => store.set(ref.path, { ...store.get(ref.path), ...data })),
      update: (ref, data) => ops.push(() => store.set(ref.path, { ...store.get(ref.path), ...data })),
      commit: async () => ops.forEach((op) => op()),
    };
  },
  runTransaction: (fn) => {
    const run = txQueue.then(async () => {
      const writes = [];
      const result = await fn({
        get: (ref) => {
          assert.equal(writes.length, 0, 'transaction reads must precede writes');
          return ref.get();
        },
        set: (ref, data) => writes.push(() => write(ref.path, data)),
        update: (ref, data) =>
          writes.push(() => write(ref.path, { ...store.get(ref.path), ...data })),
      });
      writes.forEach((apply) => apply());
      return result;
    });
    txQueue = run.catch(() => {});
    return run;
  },
};

const firestorePath = require.resolve('firebase-admin/firestore');
const { Timestamp, FieldValue } = require(firestorePath);
require.cache[firestorePath].exports = { Timestamp, FieldValue, getFirestore: () => fakeDb };

const {
  handlers,
  createOrderDraft,
  prepareReorderDraft,
  confirmOrderFromDraft,
  assertDraftConfirmable,
  revalidateReorderItems,
} = require('./order-drafts');

// ----------------------------------------------------------------------

const BASE_URL = 'https://loja.exemplo.com/';
const SESSION = { enterpriseId: 'ent-1', slug: 'super-acai', phoneDigits: '91988887777' };
const ADDRESS = { street: 'Rua A', number: '10', neighborhood: 'Centro', city: 'Belém' };

function seed() {
  store.clear();
  failCreateWith = null;
  failAfterCreateWith = null;
  const docs = {
    'publicStoreIndex/super-acai': { enterpriseId: 'ent-1' },
    'plans/pro': { code: 'pro', entitlements: ['online_orders'] },
    'enterprises/ent-1': {
      tradeName: 'Super Açaí',
      subscription: { planId: 'pro' },
      onlineStore: {
        enabled: true,
        deliveryArea: {
          mode: 'neighborhood',
          neighborhoods: [{ id: 'n1', name: 'Centro', fee: 6, active: true }],
        },
      },
    },
    'enterprises/ent-1/products/p1': { name: 'Açaí 500ml', salePrice: 22, showOnline: true },
    'enterprises/ent-1/products/p2': { name: 'Água', salePrice: 5, showOnline: true },
    'enterprises/ent-1/complementGroups/g1': {
      name: 'Adicionais',
      productIds: ['p1'],
      options: [
        { id: 'o1', name: 'Granola', price: 3 },
        { id: 'o2', name: 'Banana', price: 2 },
      ],
    },
  };
  Object.entries(docs).forEach(([path, data]) => store.set(path, data));
}

test.beforeEach(seed);

const onlineStore = () => store.get('enterprises/ent-1').onlineStore;
const draftOf = (id) => store.get(`onlineOrderDrafts/${id}`);
const ordersOf = () =>
  [...store.keys()].filter((key) => key.startsWith('enterprises/ent-1/onlineOrders/'));

const draftInput = (patch = {}) => ({
  deliveryType: 'pickup',
  paymentMethod: 'cash',
  customerName: 'Ana',
  items: [{ productId: 'p1', qty: 2, complements: [{ groupId: 'g1', optionId: 'o1', qty: 1 }] }],
  ...patch,
});

const create = (patch, session = SESSION) =>
  createOrderDraft({
    db: fakeDb,
    baseUrl: BASE_URL,
    slug: 'super-acai',
    input: draftInput(patch),
    session,
  });

const confirm = (draftId, patch = {}) =>
  confirmOrderFromDraft({ db: fakeDb, baseUrl: BASE_URL, draftId, session: SESSION, ...patch });

const reorder = (patch = {}) =>
  prepareReorderDraft({
    db: fakeDb,
    baseUrl: BASE_URL,
    slug: 'super-acai',
    session: SESSION,
    ...patch,
  });

function seedOrder(id, patch = {}) {
  store.set(`enterprises/ent-1/onlineOrders/${id}`, {
    code: `OL-${id}`,
    status: 'accepted',
    customerName: 'Ana',
    customerPhone: '(91) 98888-7777',
    customerPhoneDigits: '91988887777',
    deliveryType: 'delivery',
    customerAddressFields: ADDRESS,
    paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'Açaí 500ml', qty: 1, unitPrice: 20 }],
    createdAt: '2026-12-01T10:00:00.000Z',
    ...patch,
  });
}

// ----------------------------------------------------------------------
// Pure helpers
// ----------------------------------------------------------------------

test('revalidateReorderItems updates changed prices and skips unavailable products with warnings', () => {
  const { items, warnings } = revalidateReorderItems({
    lastOrderItems: [
      { productId: 'p1', productName: 'Açaí 500ml', qty: 2, unitPrice: 20, complements: [{ groupId: 'g1', optionId: 'o1', qty: 1 }] },
      { productId: 'p-gone', productName: 'Item Pausado', qty: 1, unitPrice: 15 },
    ],
    catalogProducts: [{ id: 'p1', name: 'Açaí 500ml', salePrice: 22 }],
    complementGroups: [
      {
        id: 'g1',
        name: 'Adicionais',
        productIds: ['p1'],
        options: [{ id: 'o1', name: 'Granola', price: 3 }],
      },
    ],
  });

  assert.equal(items.length, 1);
  assert.equal(items[0].unitPrice, 25); // 22 + 3
  assert.equal(items[0].lineTotal, 50);
  assert.equal(warnings.length, 2); // price change + removed item
});

test('revalidateReorderItems applies uniformPrice and warns about removed options', () => {
  const { items, warnings } = revalidateReorderItems({
    lastOrderItems: [
      {
        productId: 'p1',
        qty: 1,
        unitPrice: 14,
        complements: [
          { groupId: 'g1', optionId: 'o1', qty: 2 },
          { groupId: 'g1', optionId: 'gone', optionName: 'Kiwi', qty: 1 },
        ],
      },
    ],
    catalogProducts: [{ id: 'p1', name: 'Açaí', salePrice: 10 }],
    complementGroups: [
      {
        id: 'g1',
        name: 'Extras',
        productIds: ['p1'],
        pricingMode: 'same_price',
        uniformPrice: 2,
        allowMultiple: true,
        allowRepeat: true,
        maxSelections: 3,
        options: [{ id: 'o1', name: 'Granola', price: 99 }],
      },
    ],
  });
  assert.equal(items[0].unitPrice, 14);
  assert.equal(items[0].complements[0].unitPrice, 2);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Kiwi/);
});

test('revalidateReorderItems drops items whose required complements can no longer be met', () => {
  const { items, warnings } = revalidateReorderItems({
    lastOrderItems: [{ productId: 'p1', qty: 1, unitPrice: 10 }],
    catalogProducts: [{ id: 'p1', name: 'Açaí', salePrice: 10 }],
    complementGroups: [
      {
        id: 'g1',
        name: 'Tamanho',
        productIds: ['p1'],
        required: true,
        minSelections: 1,
        maxSelections: 1,
        options: [{ id: 'o1', name: 'M', price: 0 }],
      },
    ],
  });
  assert.equal(items.length, 0);
  assert.match(warnings[0], /Tamanho/);
});

test('assertDraftConfirmable enforces tenant scope, phone match, expiry and idempotency', () => {
  const now = 1_700_000_000_000;
  const session = { enterpriseId: 'ent-1', phoneDigits: '91988887777' };
  const base = { enterpriseId: 'ent-1', status: 'pending', expiresAtMs: now + 60_000 };
  const codeFor = (patch) => assertDraftConfirmable({ ...base, ...patch }, session, now).errorCode;

  assert.equal(codeFor({ status: 'confirmed', confirmedOrderId: 'ord-9' }), 'draft_already_confirmed');
  assert.equal(codeFor({ enterpriseId: 'ent-2' }), 'draft_not_found');
  assert.equal(codeFor({ sessionPhoneDigits: '91999990000' }), 'session_invalid_or_expired');
  assert.equal(codeFor({ expiresAtMs: now - 10 }), 'draft_expired');
  assert.equal(codeFor({ status: 'confirming', confirmingAtMs: now - 1_000 }), 'draft_confirming');
  assert.equal(assertDraftConfirmable(base, session, now).ok, true);
  assert.equal(assertDraftConfirmable(null, session, now).errorCode, 'draft_not_found');
  assert.equal(assertDraftConfirmable(base, null, now).errorCode, 'session_invalid_or_expired');
  // an order id is never disclosed to another customer
  const foreign = assertDraftConfirmable(
    { ...base, status: 'confirmed', confirmedOrderId: 'ord-9', sessionPhoneDigits: '91999990000' },
    session,
    now
  );
  assert.equal(foreign.confirmedOrderId, undefined);
});

// ----------------------------------------------------------------------
// Draft creation
// ----------------------------------------------------------------------

test('createOrderDraft prices from the live catalog and ignores agent-supplied prices', async () => {
  const result = await create({
    deliveryType: 'delivery',
    customerAddressFields: ADDRESS,
    items: [{ productId: 'p1', qty: 2, unitPrice: 0.01 }],
  });
  assert.equal(result.ok, true);
  assert.equal(result.subtotal, 44);
  assert.equal(result.deliveryFee, 6);
  assert.equal(result.total, 50);
  assert.equal(result.canConfirmDirectly, true);
  assert.equal(
    result.checkoutUrl,
    `https://loja.exemplo.com/p/super-acai/checkout?draft=${result.draftId}&utm_source=ai_agent&utm_medium=mcp`
  );
  const draft = draftOf(result.draftId);
  assert.equal(draft.status, 'pending');
  assert.equal(draft.sessionPhoneDigits, '91988887777');
  const ttl = draft.expiresAt.toMillis() - Date.now();
  assert.ok(ttl > 119 * 60_000 && ttl <= 120 * 60_000);
});

test('createOrderDraft rejects unavailable products, bad complements and unserved areas', async () => {
  const codeFor = async (patch) => (await create(patch)).errorCode;
  assert.equal(await codeFor({ items: [{ productId: 'nope', qty: 1 }] }), 'product_unavailable');
  assert.equal(
    await codeFor({
      items: [{ productId: 'p1', qty: 1, complements: [{ groupId: 'g1', optionId: 'x', qty: 1 }] }],
    }),
    'invalid_complements'
  );
  assert.equal(await codeFor({ items: [] }), 'invalid_order');
  assert.equal(
    await codeFor({
      deliveryType: 'delivery',
      customerAddressFields: { ...ADDRESS, neighborhood: 'Longe' },
    }),
    'out_of_delivery_area'
  );
  onlineStore().aiDiscoveryEnabled = false;
  assert.equal(await codeFor({}), 'ai_discovery_disabled');
});

test('createOrderDraft without session or address still yields a checkout link', async () => {
  const result = await create({ deliveryType: 'delivery' }, null);
  assert.equal(result.ok, true);
  assert.equal(result.canConfirmDirectly, false);
  assert.ok(result.warnings.length > 0);
  assert.equal('sessionPhoneDigits' in draftOf(result.draftId), false);
});

test('createOrderDraft reports unknown stores and foreign sessions', async () => {
  const unknown = await createOrderDraft({
    db: fakeDb,
    baseUrl: BASE_URL,
    slug: 'nope',
    input: draftInput(),
  });
  assert.equal(unknown.errorCode, 'store_not_found');
  const foreign = await create({}, { ...SESSION, enterpriseId: 'ent-2' });
  assert.equal(foreign.errorCode, 'session_invalid_or_expired');
});

// ----------------------------------------------------------------------
// Reorder
// ----------------------------------------------------------------------

test('prepareReorderDraft uses the latest non-cancelled order of the verified phone', async () => {
  seedOrder('old', { items: [{ productId: 'p2', qty: 1, unitPrice: 5 }] });
  seedOrder('latest', { createdAt: '2026-12-10T10:00:00.000Z', customerPhoneDigits: '5591988887777' });
  seedOrder('rejected', { createdAt: '2026-12-11T10:00:00.000Z', status: 'rejected' });
  seedOrder('other', { createdAt: '2026-12-12T10:00:00.000Z', customerPhoneDigits: '81988887777' });

  const result = await reorder();
  assert.equal(result.ok, true);
  assert.equal(draftOf(result.draftId).originOrderId, 'latest');
  assert.equal(result.items[0].unitPrice, 22);
  assert.equal(result.total, 28);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.canConfirmDirectly, true);
});

test('prepareReorderDraft never exposes the order of another phone', async () => {
  // Same last 10 digits, different area code
  seedOrder('other', { customerPhoneDigits: '81988887777' });
  assert.equal((await reorder({ orderId: 'other' })).errorCode, 'order_not_found');
  assert.equal((await reorder({ orderId: '../../x' })).errorCode, 'order_not_found');
  assert.equal((await reorder()).errorCode, 'order_not_found');
  assert.equal((await reorder({ session: null })).errorCode, 'session_invalid_or_expired');
});

test('prepareReorderDraft turns a table order into pickup and cleans the name', async () => {
  seedOrder('table', { deliveryType: 'table', customerName: 'Mesa 5 · Ana' });
  const result = await reorder();
  assert.equal(result.deliveryType, 'pickup');
  assert.equal(draftOf(result.draftId).customerName, 'Ana');
  assert.ok(result.warnings.some((warning) => /retirada/i.test(warning)));
});

// ----------------------------------------------------------------------
// Confirmation
// ----------------------------------------------------------------------

test('confirmOrderFromDraft creates the order with MCP attribution and links the draft', async () => {
  const { draftId } = await create();
  const result = await confirm(draftId, { notes: 'Sem gelo' });
  assert.equal(result.ok, true);
  assert.equal(result.total, 50);
  assert.equal(result.statusUrl, `https://loja.exemplo.com/p/super-acai/order/${result.orderId}`);
  const order = store.get(`enterprises/ent-1/onlineOrders/${result.orderId}`);
  assert.equal(order.orderSource, 'mcp_agent');
  assert.deepEqual(order.utm, { source: 'ai_agent', medium: 'mcp' });
  assert.equal(order.customerPhoneDigits, '91988887777');
  assert.equal(order.notes, 'Sem gelo');
  assert.equal(draftOf(draftId).status, 'confirmed');
  assert.equal(draftOf(draftId).confirmedOrderId, result.orderId);
});

test('concurrent and repeated confirmations create exactly one order', async () => {
  const { draftId } = await create();
  const results = await Promise.all([confirm(draftId), confirm(draftId), confirm(draftId)]);
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(ordersOf().length, 1);

  const again = await confirm(draftId);
  assert.equal(again.errorCode, 'draft_already_confirmed');
  assert.equal(again.confirmedOrderId, results.find((result) => result.ok).orderId);
  assert.ok(again.statusUrl.endsWith(again.confirmedOrderId));
  assert.equal(ordersOf().length, 1);
});

test('recoverable failures leave the draft pending and retryable', async () => {
  const { draftId } = await create();
  const failsWith = async (errorCode) => {
    assert.equal((await confirm(draftId)).errorCode, errorCode);
    assert.equal(draftOf(draftId).status, 'pending');
    assert.equal(ordersOf().length, 0);
  };

  onlineStore().enabled = false;
  await failsWith('store_closed');
  onlineStore().enabled = true;

  onlineStore().mcpOrderingEnabled = false;
  await failsWith('mcp_ordering_disabled');
  onlineStore().mcpOrderingEnabled = true;

  onlineStore().minOrderAmount = 100;
  await failsWith('below_min_order');
  onlineStore().minOrderAmount = 0;

  store.get('enterprises/ent-1/products/p1').salePrice = 30;
  await failsWith('price_changed');
  store.get('enterprises/ent-1/products/p1').salePrice = 22;

  assert.equal((await confirm(draftId)).ok, true);
});

test('store_closed thrown while placing the order reverts the draft', async () => {
  const { HttpsError } = require('firebase-functions/v2/https');
  const { draftId } = await create();
  failCreateWith = new HttpsError('failed-precondition', 'store_closed');
  assert.equal((await confirm(draftId)).errorCode, 'store_closed');
  assert.equal(draftOf(draftId).status, 'pending');
});

test('unexpected failures release the draft and propagate', async () => {
  const { draftId } = await create();
  failCreateWith = new Error('unavailable');
  await assert.rejects(confirm(draftId), /unavailable/);
  assert.equal(draftOf(draftId).status, 'pending');
});

test('an error after the order was written is reported as success, not retried', async () => {
  const { draftId } = await create();
  failAfterCreateWith = new Error('deadline exceeded');
  const result = await confirm(draftId);
  assert.equal(result.ok, true);
  assert.equal(draftOf(draftId).status, 'confirmed');
  assert.equal(ordersOf().length, 1);
});

test('an interrupted confirmation is recovered from its reserved order id', async () => {
  const { draftId } = await create();
  const draft = draftOf(draftId);
  store.set(`onlineOrderDrafts/${draftId}`, {
    ...draft,
    status: 'confirming',
    confirmingAtMs: Date.now(),
    reservedOrderId: 'res1',
  });
  assert.equal((await confirm(draftId)).errorCode, 'draft_confirming');

  store.set('enterprises/ent-1/onlineOrders/res1', { code: 'OL-res1', total: 50 });
  const result = await confirm(draftId);
  assert.equal(result.errorCode, 'draft_already_confirmed');
  assert.equal(result.confirmedOrderId, 'res1');
  assert.equal(result.confirmedOrderCode, 'OL-res1');
  assert.equal(ordersOf().length, 1);
});

test('a stale confirmation lock without an order can be retried', async () => {
  const { draftId } = await create();
  Object.assign(draftOf(draftId), {
    status: 'confirming',
    confirmingAtMs: Date.now() - 10 * 60_000,
    reservedOrderId: 'res1',
  });
  const result = await confirm(draftId);
  assert.equal(result.ok, true);
  assert.equal(result.orderId, 'res1');
});

test('confirmOrderFromDraft binds anonymous drafts to the confirming phone', async () => {
  const { draftId } = await create({}, null);
  assert.equal((await confirm(draftId)).ok, true);
  const other = await confirm(draftId, { session: { ...SESSION, phoneDigits: '91911112222' } });
  assert.equal(other.errorCode, 'session_invalid_or_expired');
});

test('confirmOrderFromDraft asks for missing data and rejects unaccepted payments', async () => {
  const { draftId } = await create({ customerName: '', paymentMethod: undefined });
  assert.equal((await confirm(draftId, { paymentMethod: 'cash' })).errorCode, 'missing_order_data');
  const second = await create({ paymentMethod: undefined });
  assert.equal(second.canConfirmDirectly, true);
  assert.equal((await confirm(second.draftId)).errorCode, 'missing_order_data');
  onlineStore().paymentMethodsOnDelivery = ['cash'];
  assert.equal(
    (await confirm(second.draftId, { paymentMethod: 'credit_card' })).errorCode,
    'invalid_payment_method'
  );
  assert.equal((await confirm(second.draftId, { paymentMethod: 'cash' })).ok, true);
  assert.equal((await confirm('../x')).errorCode, 'draft_not_found');
});

// ----------------------------------------------------------------------
// erpActions handler
// ----------------------------------------------------------------------

test('getOnlineOrderDraft returns only pending drafts of the requested store', async () => {
  const { draftId } = await create({ notes: 'Oi' });
  const read = (data) => handlers.getOnlineOrderDraft({ data });

  const draft = await read({ slug: 'super-acai', draftId });
  assert.deepEqual(Object.keys(draft).sort(), [
    'customerAddress',
    'customerAddressFields',
    'customerName',
    'customerPhone',
    'deliveryFee',
    'deliveryType',
    'draftId',
    'items',
    'notes',
    'paymentMethod',
    'slug',
    'subtotal',
    'total',
    'warnings',
  ]);
  assert.equal(draft.total, 50);
  assert.equal(draft.notes, 'Oi');

  assert.equal(await read({ slug: 'outra', draftId }), null);
  assert.equal(await read({ slug: 'super-acai', draftId: 'missing' }), null);
  await assert.rejects(read({ slug: 'super-acai', draftId: '../x' }), { code: 'invalid-argument' });

  draftOf(draftId).expiresAt = Timestamp.fromMillis(Date.now() - 1);
  assert.equal(await read({ slug: 'super-acai', draftId }), null);
  draftOf(draftId).expiresAt = Timestamp.fromMillis(Date.now() + 60_000);
  draftOf(draftId).status = 'confirmed';
  assert.equal(await read({ slug: 'super-acai', draftId }), null);
});
