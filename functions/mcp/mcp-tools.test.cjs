const test = require('node:test');
const assert = require('node:assert/strict');

// ----------------------------------------------------------------------
// In-memory Firestore (installed before the modules under test are loaded)
// ----------------------------------------------------------------------

const store = new Map();
let autoId = 0;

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
    set: async (data) => store.set(path, { ...data }),
    update: async (data) => store.set(path, { ...store.get(path), ...data }),
    create: async (data) => {
      if (store.has(path)) throw new Error('ALREADY_EXISTS');
      store.set(path, { ...data });
    },
  };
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
        .filter((snap) =>
          filters.every(([field, op, value]) =>
            op === 'in' ? value.includes(snap.data()[field]) : snap.data()[field] === value
          )
        );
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
      update: (ref, data) =>
        ops.push(() => store.set(ref.path, { ...store.get(ref.path), ...data })),
      commit: async () => ops.forEach((op) => op()),
    };
  },
  runTransaction: async (fn) => {
    const writes = [];
    const result = await fn({
      get: (ref) => ref.get(),
      set: (ref, data) => writes.push(() => ref.set(data)),
      update: (ref, data) => writes.push(() => ref.update(data)),
    });
    for (const apply of writes) await apply();
    return result;
  },
};

const firestorePath = require.resolve('firebase-admin/firestore');
const { Timestamp, FieldValue } = require(firestorePath);
require.cache[firestorePath].exports = { Timestamp, FieldValue, getFirestore: () => fakeDb };

const whatsappService = require('../whatsapp/whatsapp-service');
const { dispatchMcpJsonRpc } = require('./mcp-protocol');
const { createMcpRegistry } = require('./mcp-tools');

// ----------------------------------------------------------------------

const BASE_URL = 'https://loja.exemplo.com';
const PHONE = '91988887777';
let sentMessages = [];
let whatsappResult = { ok: true };

whatsappService.sendDirectWhatsappTextForEnterprise = async (message) => {
  sentMessages.push(message);
  return whatsappResult;
};

function indexDoc(enterpriseId, storeName, patch = {}) {
  return {
    enterpriseId,
    storeName,
    enabled: true,
    city: 'Belém',
    cityNormalized: 'belem',
    categories: ['Açaí'],
    topProducts: [{ name: 'Açaí 500ml', price: 22 }],
    ...patch,
  };
}

test.beforeEach(() => {
  store.clear();
  sentMessages = [];
  whatsappResult = { ok: true };
  const docs = {
    'plans/pro': { code: 'pro', entitlements: ['online_orders'] },
    'publicStoreIndex/super-acai': indexDoc('ent-1', 'Super Açaí'),
    'publicStoreIndex/pizza-sul': indexDoc('ent-2', 'Pizza Sul', {
      city: 'Curitiba',
      cityNormalized: 'curitiba',
      categories: ['Pizza'],
      topProducts: [],
    }),
    'publicStoreIndex/privada': indexDoc('ent-3', 'Privada', { aiDiscoveryEnabled: false }),
    'publicStoreIndex/inativa': indexDoc('ent-4', 'Inativa', { enabled: false }),
    'enterprises/ent-1': {
      tradeName: 'Super Açaí',
      city: 'Belém',
      subscription: { planId: 'pro' },
      onlineStore: {
        enabled: true,
        estimatedMinutes: 35,
        pixKey: 'secret-pix',
        deliveryArea: {
          mode: 'neighborhood',
          blockOutsideArea: true,
          neighborhoods: [{ id: 'n1', name: 'Centro', fee: 6, active: true }],
        },
      },
    },
    'enterprises/ent-3': { onlineStore: { enabled: true, aiDiscoveryEnabled: false } },
    'enterprises/ent-4': { onlineStore: { enabled: false } },
    'enterprises/ent-1/products/p1': {
      name: 'Açaí 500ml',
      category: 'Açaí',
      salePrice: 22,
      showOnline: true,
    },
    'enterprises/ent-1/products/p2': {
      name: 'Água',
      category: 'Bebidas',
      salePrice: 5,
      showOnline: true,
    },
    'enterprises/ent-1/complementGroups/g1': {
      name: 'Adicionais',
      productIds: ['p1'],
      options: [{ id: 'o1', name: 'Granola', price: 3 }],
    },
  };
  Object.entries(docs).forEach(([path, data]) => store.set(path, data));
});

const registry = createMcpRegistry({ db: fakeDb, baseUrl: BASE_URL, clientIp: '9.9.9.9' });

async function rpc(method, params) {
  return (await dispatchMcpJsonRpc({ jsonrpc: '2.0', id: 1, method, params }, registry)).body;
}

async function call(name, args) {
  const body = await rpc('tools/call', { name, arguments: args });
  assert.ok(body.result, JSON.stringify(body.error));
  return body.result.structuredContent;
}

async function login(slug = 'super-acai', customerPhone = PHONE) {
  const { challengeId } = await call('request_customer_otp', { slug, customerPhone });
  const code = sentMessages.at(-1).text.match(/\*(\d{6})\*/)[1];
  return (await call('verify_customer_otp', { challengeId, code })).sessionToken;
}

function seedOrder(id, patch = {}) {
  store.set(`enterprises/ent-1/onlineOrders/${id}`, {
    code: `OL-${id}`,
    status: 'accepted',
    fulfillmentStatus: 'accepted',
    customerName: 'Ana',
    customerPhone: PHONE,
    customerPhoneDigits: PHONE,
    deliveryType: 'pickup',
    paymentMethod: 'cash',
    items: [{ productId: 'p1', productName: 'Açaí 500ml', qty: 1, unitPrice: 20 }],
    total: 20,
    createdAt: '2026-12-01T10:00:00.000Z',
    ...patch,
  });
}

const DRAFT = {
  slug: 'super-acai',
  deliveryType: 'pickup',
  customerName: 'Ana',
  items: [{ productId: 'p1', qty: 2, complements: [{ groupId: 'g1', optionId: 'o1', qty: 1 }] }],
};

function assertSemanticError(result, errorCode) {
  assert.equal(result.errorCode, errorCode);
  assert.ok(result.message, 'message');
  assert.ok(result.suggestedAction, 'suggestedAction');
}

// ----------------------------------------------------------------------
// Discovery tools
// ----------------------------------------------------------------------

test('every tool has a description and a strict object schema', () => {
  assert.equal(registry.tools.length, 10);
  registry.tools.forEach((tool) => {
    assert.ok(tool.description.length > 20, tool.name);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
  });
  const confirm = registry.tools.find((t) => t.name === 'confirm_order_from_draft').inputSchema;
  assert.deepEqual(confirm.properties.paymentMethod.enum, [
    'cash',
    'pix',
    'debit_card',
    'credit_card',
  ]);
  assert.ok(confirm.properties.paymentMethod.description);
});

test('search_stores matches without accents and hides opted-out stores', async () => {
  const slugs = async (args) => (await call('search_stores', args)).stores.map((s) => s.slug);
  assert.deepEqual(await slugs({ query: 'acai em Belém' }), ['super-acai']);
  assert.deepEqual(await slugs({ city: 'CURITIBA' }), ['pizza-sul']);
  assert.deepEqual(await slugs({ category: 'pizza' }), ['pizza-sul']);
  assert.deepEqual((await slugs({})).sort(), ['pizza-sul', 'super-acai']);
  assert.equal((await slugs({ limit: 1 })).length, 1);

  const [found] = (await call('search_stores', { query: 'super' })).stores;
  assert.equal(found.storeUrl, `${BASE_URL}/p/super-acai`);
  assert.equal(found.llmsUrl, `${BASE_URL}/p/super-acai/llms.txt`);
  assert.equal(found.enterpriseId, undefined);

  const none = await call('search_stores', { query: 'sushi' });
  assert.deepEqual(none.stores, []);
  assert.ok(none.suggestedAction);
});

test('get_store_menu returns filtered products with only their complement groups', async () => {
  const all = await call('get_store_menu', { slug: 'super-acai' });
  assert.equal(all.isOpen, true);
  assert.equal(all.products.length, 2);
  assert.equal(all.complementGroups[0].options[0].optionId, 'o1');
  assert.doesNotMatch(JSON.stringify(all), /secret-pix|ent-1/);

  const drinks = await call('get_store_menu', { slug: 'super-acai', category: 'bebidas' });
  assert.deepEqual(drinks.products.map((p) => p.productId), ['p2']);
  assert.deepEqual(drinks.complementGroups, []);

  const search = await call('get_store_menu', { slug: 'super-acai', search: 'acai' });
  assert.deepEqual(search.products.map((p) => p.productId), ['p1']);
});

test('store errors are semantic for unknown, disabled and opted-out stores', async () => {
  assertSemanticError(await call('get_store_menu', { slug: 'nope' }), 'store_not_found');
  assertSemanticError(await call('get_store_menu', { slug: '' }), 'store_not_found');
  assertSemanticError(await call('get_store_menu', { slug: 'inativa' }), 'store_not_found');
  assertSemanticError(await call('get_store_menu', { slug: 'privada' }), 'ai_discovery_disabled');
  const otp = await call('request_customer_otp', { slug: 'privada', customerPhone: PHONE });
  assertSemanticError(otp, 'ai_discovery_disabled');
  assert.equal(sentMessages.length, 0);
});

test('quote_delivery covers served, unserved, incomplete and pickup', async () => {
  const quote = (args) => call('quote_delivery', { slug: 'super-acai', ...args });
  const served = await quote({ deliveryType: 'delivery', neighborhood: 'centro' });
  assert.equal(served.deliverable, true);
  assert.equal(served.fee, 6);
  assert.equal(served.estimatedMinutes, 35);

  const unserved = await quote({ deliveryType: 'delivery', neighborhood: 'Longe' });
  assert.equal(unserved.deliverable, false);
  assert.equal(unserved.reason, 'neighborhood_not_served');
  assert.ok(unserved.suggestedAction);

  const incomplete = await quote({ deliveryType: 'delivery' });
  assert.equal(incomplete.reason, 'neighborhood_missing');
  assert.equal((await quote({ deliveryType: 'pickup' })).fee, 0);

  store.get('enterprises/ent-1').onlineStore.acceptDelivery = false;
  assertSemanticError(
    await quote({ deliveryType: 'delivery', neighborhood: 'Centro' }),
    'delivery_disabled'
  );
});

// ----------------------------------------------------------------------
// OTP and customer tools
// ----------------------------------------------------------------------

test('OTP flow issues a session without exposing internal identifiers', async () => {
  const request = await call('request_customer_otp', { slug: 'super-acai', customerPhone: PHONE });
  assert.equal(request.channel, 'whatsapp');
  assert.doesNotMatch(JSON.stringify(request), /\b\d{6}\b/);
  assert.equal(sentMessages[0].enterpriseId, 'ent-1');

  const wrong = await call('verify_customer_otp', {
    challengeId: request.challengeId,
    code: '000000',
  });
  assertSemanticError(wrong, 'otp_invalid');

  const code = sentMessages[0].text.match(/\*(\d{6})\*/)[1];
  const verified = await call('verify_customer_otp', { challengeId: request.challengeId, code });
  assert.ok(verified.sessionToken);
  assert.equal(verified.enterpriseId, undefined);
});

test('request_customer_otp points to the checkout link when WhatsApp is unavailable', async () => {
  whatsappResult = { ok: false };
  const result = await call('request_customer_otp', { slug: 'super-acai', customerPhone: PHONE });
  assertSemanticError(result, 'whatsapp_not_configured');
  assert.match(result.suggestedAction, /create_order_draft/);
});

test('a session is rejected by another store in every session tool', async () => {
  const sessionToken = await login();
  const args = { slug: 'pizza-sul', sessionToken };
  for (const [name, extra] of [
    ['get_customer_last_orders', {}],
    ['prepare_reorder_draft', {}],
    ['create_order_draft', { ...DRAFT, slug: 'pizza-sul' }],
    ['confirm_order_from_draft', { draftId: 'd1' }],
    ['get_order_status', { orderId: 'o1' }],
  ]) {
    assertSemanticError(await call(name, { ...extra, ...args }), 'session_invalid_or_expired');
  }
});

test('get_customer_last_orders lists only the verified customer, newest first', async () => {
  seedOrder('old');
  seedOrder('new', { createdAt: '2026-12-10T10:00:00.000Z' });
  seedOrder('with55', { customerPhoneDigits: `55${PHONE}`, createdAt: '2026-12-05T10:00:00.000Z' });
  seedOrder('cancelled', { status: 'cancelled' });
  seedOrder('foreign', { customerPhoneDigits: '81988887777' });
  const sessionToken = await login();
  const args = { slug: 'super-acai', sessionToken };
  const { orders } = await call('get_customer_last_orders', args);
  assert.deepEqual(orders.map((o) => o.orderId), ['new', 'with55', 'old']);
  assert.equal(orders[0].items[0].name, 'Açaí 500ml');
  assert.equal((await call('get_customer_last_orders', { ...args, limit: 1 })).orders.length, 1);
});

test('get_order_status needs a session or the exact phone and never reveals foreign orders', async () => {
  seedOrder('o1');
  const status = (args) => call('get_order_status', { slug: 'super-acai', orderId: 'o1', ...args });

  const byPhone = await status({ customerPhone: '+55 (91) 98888-7777' });
  assert.equal(byPhone.status, 'preparing');
  assert.equal(byPhone.code, 'OL-o1');
  assert.equal(byPhone.estimatedMinutes, 35);
  assert.equal(byPhone.customerName, undefined);

  assert.equal((await status({ sessionToken: await login() })).status, 'preparing');
  assertSemanticError(await status({}), 'missing_customer_identity');
  assertSemanticError(await status({ sessionToken: 'bad' }), 'session_invalid_or_expired');
  assert.equal(
    (await status({ sessionToken: 'bad', customerPhone: PHONE })).status,
    'preparing'
  );
  // Same area-code-less digits, short phone and unknown/unsafe ids are indistinguishable.
  for (const args of [
    { customerPhone: '81988887777' },
    { customerPhone: '88887777' },
    { customerPhone: '' , sessionToken: undefined, orderId: 'o1' },
    { customerPhone: PHONE, orderId: 'zzz' },
    { customerPhone: PHONE, orderId: '../x/y' },
  ]) {
    const result = await status(args);
    assert.ok(['order_not_found', 'missing_customer_identity'].includes(result.errorCode));
  }

  seedOrder('o1', { status: 'cancelled', fulfillmentStatus: 'preparing' });
  assert.equal((await status({ customerPhone: PHONE })).status, 'cancelled');
});

// ----------------------------------------------------------------------
// Draft tools
// ----------------------------------------------------------------------

test('create_order_draft works without a session and returns the checkout link', async () => {
  const draft = await call('create_order_draft', DRAFT);
  assert.equal(draft.total, 50);
  assert.equal(draft.canConfirmDirectly, false);
  assert.ok(draft.checkoutUrl.startsWith(`${BASE_URL}/p/super-acai/checkout?draft=`));

  const missing = await call('create_order_draft', {
    ...DRAFT,
    items: [{ productId: 'gone', qty: 1 }],
  });
  assertSemanticError(missing, 'product_unavailable');
});

test('reorder, confirm and repeated confirm produce exactly one order', async () => {
  seedOrder('last');
  const sessionToken = await login();
  const auth = { slug: 'super-acai', sessionToken };

  const draft = await call('prepare_reorder_draft', auth);
  assert.equal(draft.total, 22);
  assert.equal(draft.warnings.length, 1);
  assert.equal(draft.canConfirmDirectly, true);

  const args = { ...auth, draftId: draft.draftId, paymentMethod: 'cash' };
  const confirmed = await call('confirm_order_from_draft', args);
  assert.ok(confirmed.orderId);
  assert.ok(confirmed.statusUrl.endsWith(`/order/${confirmed.orderId}`));

  const again = await call('confirm_order_from_draft', args);
  assertSemanticError(again, 'draft_already_confirmed');
  assert.equal(again.confirmedOrderId, confirmed.orderId);
  const orders = [...store.keys()].filter((k) => k.startsWith('enterprises/ent-1/onlineOrders/'));
  assert.equal(orders.length, 2);
});

test('confirm_order_from_draft gives wait-and-retry guidance while another attempt runs', async () => {
  const sessionToken = await login();
  const auth = { slug: 'super-acai', sessionToken };
  const { draftId } = await call('create_order_draft', { ...DRAFT, sessionToken });
  Object.assign(store.get(`onlineOrderDrafts/${draftId}`), {
    status: 'confirming',
    confirmingAtMs: Date.now(),
  });
  const result = await call('confirm_order_from_draft', { ...auth, draftId });
  assertSemanticError(result, 'draft_confirming');
  assert.equal(result.retryAfterSeconds, 10);
  assert.match(result.suggestedAction, /mesmo draftId/);
});

// ----------------------------------------------------------------------
// Resources and index wiring
// ----------------------------------------------------------------------

test('resources expose the directory and each store menu', async () => {
  const { resources } = (await rpc('resources/list')).result;
  assert.deepEqual(resources.map((r) => r.uri), ['stores://directory']);
  const { resourceTemplates } = (await rpc('resources/templates/list')).result;
  assert.deepEqual(resourceTemplates.map((r) => r.uriTemplate), ['store://{slug}/llms.txt']);

  const read = async (uri) => rpc('resources/read', { uri });
  const directory = (await read('stores://directory')).result.contents[0];
  assert.match(directory.text, /super-acai/);
  assert.doesNotMatch(directory.text, /privada|inativa/);
  const menu = (await read('store://super-acai/llms.txt')).result.contents[0];
  assert.equal(menu.mimeType, 'text/markdown');
  assert.match(menu.text, /productId: p1/);

  for (const uri of [
    'store://nope/llms.txt',
    'store://privada/llms.txt',
    'store://inativa/llms.txt',
    'store://%E0%A4%A/llms.txt',
    'file:///etc/passwd',
  ]) {
    assert.equal((await read(uri)).error.code, -32002, uri);
  }
});

test('index.js exports the gateway and routes getOnlineOrderDraft through erpActions', async () => {
  const functionsIndex = require('../index');
  assert.equal(typeof functionsIndex.aiGatewayHttp, 'function');
  const { draftId } = await call('create_order_draft', DRAFT);
  const hydrated = await functionsIndex.erpActions.run({
    data: { action: 'getOnlineOrderDraft', slug: 'super-acai', draftId },
  });
  assert.equal(hydrated.draftId, draftId);
});

test('legacy publicStoreIndex doc falls back to enterprise onlineStore flags and storeName', async () => {
  // Legacy index doc containing only { enterpriseId, updatedAt }
  store.set('publicStoreIndex/legacy-ok', { enterpriseId: 'ent-legacy-ok', updatedAt: '2026-01-01' });
  store.set('enterprises/ent-legacy-ok', {
    tradeName: 'Açaí Raiz',
    onlineStore: { enabled: true },
  });

  store.set('publicStoreIndex/legacy-disabled', {
    enterpriseId: 'ent-legacy-disabled',
    updatedAt: '2026-01-01',
  });
  store.set('enterprises/ent-legacy-disabled', {
    tradeName: 'Loja Desativada',
    onlineStore: { enabled: false },
  });

  store.set('publicStoreIndex/legacy-optout', {
    enterpriseId: 'ent-legacy-optout',
    updatedAt: '2026-01-01',
  });
  store.set('enterprises/ent-legacy-optout', {
    tradeName: 'Loja Privada',
    onlineStore: { enabled: true, aiDiscoveryEnabled: false },
  });

  const ok = await call('request_customer_otp', { slug: 'legacy-ok', customerPhone: PHONE });
  assert.equal(ok.channel, 'whatsapp');
  assert.ok(ok.challengeId);
  assert.equal(sentMessages.length, 1);
  assert.match(sentMessages[0].text, /Açaí Raiz/);

  const disabled = await call('request_customer_otp', {
    slug: 'legacy-disabled',
    customerPhone: PHONE,
  });
  assertSemanticError(disabled, 'store_not_found');

  const optout = await call('request_customer_otp', {
    slug: 'legacy-optout',
    customerPhone: PHONE,
  });
  assertSemanticError(optout, 'ai_discovery_disabled');
});
