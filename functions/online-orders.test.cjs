const test = require('node:test');
const assert = require('node:assert/strict');

// ----------------------------------------------------------------------
// Minimal in-memory Firestore, installed before online-orders.js is loaded
// ----------------------------------------------------------------------

let store = new Map();
let failPaths = new Set();
let autoId = 0;
let beforeTransaction = null;

function snapOf(path) {
  const data = store.get(path);
  return { id: path.split('/').pop(), exists: data !== undefined, data: () => data, ref: docRef(path) };
}

function write(path, data, options) {
  store.set(path, options?.merge ? { ...(store.get(path) || {}), ...data } : { ...data });
}

function docRef(path) {
  return {
    id: path.split('/').pop(),
    path,
    get: async () => {
      if (failPaths.has(path)) throw new Error('unavailable');
      return snapOf(path);
    },
    set: async (data, options) => write(path, data, options),
    update: async (data) => write(path, data, { merge: true }),
  };
}

function queryRef(path, filters = []) {
  return {
    where: (field, _op, value) => queryRef(path, [...filters, [field, value]]),
    orderBy: () => queryRef(path, filters),
    limit: () => queryRef(path, filters),
    doc: (id) => docRef(`${path}/${id || `auto-${(autoId += 1)}`}`),
    get: async () => {
      const depth = path.split('/').length + 1;
      const docs = [...store.keys()]
        .filter((key) => key.startsWith(`${path}/`) && key.split('/').length === depth)
        .map(snapOf)
        .filter((d) => filters.every(([field, value]) => d.data()[field] === value));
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
      set: (ref, data, options) => ops.push(() => write(ref.path, data, options)),
      update: (ref, data) => ops.push(() => write(ref.path, data, { merge: true })),
      delete: (ref) => ops.push(() => store.delete(ref.path)),
      commit: async () => ops.forEach((op) => op()),
    };
  },
  runTransaction: async (fn) => {
    beforeTransaction?.();
    const writes = [];
    const result = await fn({
      get: (ref) => {
        assert.equal(writes.length, 0, 'transaction reads must precede writes');
        return ref.get();
      },
      set: (ref, data) => writes.push(() => write(ref.path, data)),
      update: (ref, data) => writes.push(() => write(ref.path, data, { merge: true })),
    });
    writes.forEach((apply) => apply());
    return result;
  },
};

const firestorePath = require.resolve('firebase-admin/firestore');
require.cache[firestorePath] = {
  id: firestorePath,
  filename: firestorePath,
  loaded: true,
  exports: {
    getFirestore: () => fakeDb,
    FieldValue: { increment: (n) => n, serverTimestamp: () => 'ts', delete: () => undefined },
  },
};

const onlineOrders = require('./online-orders');

// ----------------------------------------------------------------------

const ORDER_DATA = {
  slug: 'super-acai',
  deliveryType: 'pickup',
  paymentMethod: 'cash',
  customerName: 'Ana',
  customerPhone: '91988887777',
  items: [{ productId: 'p1', qty: 1 }],
};

const ADMIN_AUTH = { uid: 'u1', token: { enterpriseId: 'ent-1', role: 'admin' } };

function seed() {
  failPaths = new Set();
  beforeTransaction = null;
  store = new Map([
    ['publicStoreIndex/super-acai', { enterpriseId: 'ent-1', staleField: 'old' }],
    ['plans/pro', { code: 'pro', entitlements: ['online_orders'] }],
    [
      'enterprises/ent-1',
      {
        tradeName: 'Super Açaí',
        city: 'Belém',
        subscription: { planId: 'pro' },
        onlineStore: { enabled: true, slug: 'super-acai' },
      },
    ],
    [
      'enterprises/ent-1/products/p1',
      { name: 'Açaí </script> 500ml', category: 'Açaí', salePrice: 22, active: true, showOnline: true },
    ],
  ]);
}

const orderOf = (result) => store.get(`enterprises/ent-1/onlineOrders/${result.orderId}`);

test('public placeOnlineOrder ignores a client-supplied orderSource', async () => {
  seed();
  const result = await onlineOrders.placeOnlineOrder.run({
    data: { ...ORDER_DATA, orderSource: 'mcp_agent' },
  });
  assert.equal(orderOf(result).orderSource, 'online_catalog');
});

test('placeOnlineOrderInternal persists orderSource mcp_agent', async () => {
  seed();
  const result = await onlineOrders.placeOnlineOrderInternal(ORDER_DATA, {
    orderSource: 'mcp_agent',
  });
  assert.equal(orderOf(result).orderSource, 'mcp_agent');
});

test('placeOnlineOrder rejects draftId with invalid characters', async () => {
  seed();
  store.set('onlineOrderDrafts/d1', { enterpriseId: 'ent-1', status: 'pending' });
  const result = await onlineOrders.placeOnlineOrder.run({
    data: { ...ORDER_DATA, draftId: '../../d1' },
  });
  assert.ok(orderOf(result));
  assert.equal(store.get('onlineOrderDrafts/d1').status, 'pending');
});

test('placeOnlineOrder confirms the matching draft', async () => {
  seed();
  store.set('onlineOrderDrafts/d1', { enterpriseId: 'ent-1', status: 'pending' });
  const result = await onlineOrders.placeOnlineOrder.run({ data: { ...ORDER_DATA, draftId: 'd1' } });
  const draft = store.get('onlineOrderDrafts/d1');
  assert.equal(draft.status, 'confirmed');
  assert.equal(draft.confirmedOrderId, result.orderId);
  assert.equal(draft.confirmedOrderCode, result.code);
});

const orderCount = () =>
  [...store.keys()].filter((key) => key.startsWith('enterprises/ent-1/onlineOrders/')).length;

test('placeOnlineOrder leaves foreign and missing drafts untouched', async () => {
  seed();
  const foreign = { enterpriseId: 'ent-2', status: 'confirmed', confirmedOrderId: 'other' };
  store.set('onlineOrderDrafts/foreign', foreign);
  for (const draftId of ['foreign', 'missing']) {
    const result = await onlineOrders.placeOnlineOrder.run({ data: { ...ORDER_DATA, draftId } });
    assert.ok(orderOf(result));
  }
  assert.deepEqual(store.get('onlineOrderDrafts/foreign'), foreign);
  assert.equal(store.has('onlineOrderDrafts/missing'), false);
});

test('placeOnlineOrder rejects a draft already confirmed or being confirmed', async () => {
  for (const status of ['confirmed', 'confirming']) {
    seed();
    const draft = { enterpriseId: 'ent-1', status };
    store.set('onlineOrderDrafts/d1', draft);
    await assert.rejects(
      onlineOrders.placeOnlineOrder.run({ data: { ...ORDER_DATA, draftId: 'd1' } }),
      { code: 'already-exists', message: 'draft_already_confirmed' }
    );
    assert.equal(orderCount(), 0);
    assert.deepEqual(store.get('onlineOrderDrafts/d1'), draft);
  }
});

test('placeOnlineOrder rejects a draft claimed by the chat while the order is validated', async () => {
  seed();
  store.set('onlineOrderDrafts/d1', { enterpriseId: 'ent-1', status: 'pending' });
  beforeTransaction = () => {
    store.get('onlineOrderDrafts/d1').status = 'confirming';
  };
  await assert.rejects(
    onlineOrders.placeOnlineOrder.run({ data: { ...ORDER_DATA, draftId: 'd1' } }),
    { code: 'already-exists', message: 'draft_already_confirmed' }
  );
  assert.equal(orderCount(), 0);
});

test('submitting the same draft twice creates a single order', async () => {
  seed();
  store.set('onlineOrderDrafts/d1', { enterpriseId: 'ent-1', status: 'pending' });
  const place = () => onlineOrders.placeOnlineOrder.run({ data: { ...ORDER_DATA, draftId: 'd1' } });
  await place();
  await assert.rejects(place(), { code: 'already-exists' });
  assert.equal(orderCount(), 1);
});

test('no order is created when the draft status cannot be read', async () => {
  seed();
  failPaths.add('onlineOrderDrafts/d1');
  await assert.rejects(
    onlineOrders.placeOnlineOrder.run({ data: { ...ORDER_DATA, draftId: 'd1' } }),
    /unavailable/
  );
  assert.equal(orderCount(), 0);
});

test('upsertOnlineStoreConfig replaces the index with the enriched summary', async () => {
  seed();
  await onlineOrders.upsertOnlineStoreConfig.run({
    auth: ADMIN_AUTH,
    data: { enterpriseId: 'ent-1', onlineStore: { slug: 'super-acai', enabled: true } },
  });
  const index = store.get('publicStoreIndex/super-acai');
  assert.equal(index.enterpriseId, 'ent-1');
  assert.equal(index.cityNormalized, 'belem');
  assert.equal(index.topProducts.length, 1);
  assert.equal(index.aiDiscoveryEnabled, true);
  assert.equal('staleField' in index, false);
  assert.equal(store.get('enterprises/ent-1').onlineStore.mcpOrderingEnabled, true);
});

test('upsertOnlineStoreConfig keeps a stored opt-out when the client omits the flags', async () => {
  seed();
  store.get('enterprises/ent-1').onlineStore.aiDiscoveryEnabled = false;
  await onlineOrders.upsertOnlineStoreConfig.run({
    auth: ADMIN_AUTH,
    data: { enterpriseId: 'ent-1', onlineStore: { slug: 'super-acai', enabled: true } },
  });
  assert.equal(store.get('publicStoreIndex/super-acai').aiDiscoveryEnabled, false);
  assert.equal(store.get('enterprises/ent-1').onlineStore.aiDiscoveryEnabled, false);
});

test('publicStoreShareMeta JSON-LD uses effective promotional Offer.price', async () => {
  seed();
  store.get('enterprises/ent-1/products/p1').promoActive = true;
  store.get('enterprises/ent-1/products/p1').discountType = 'fixed';
  store.get('enterprises/ent-1/products/p1').discountValue = 2;
  let html = '';
  const res = {
    set: () => res,
    status: () => res,
    type: () => res,
    setHeader: () => res,
    getHeader: () => undefined,
    on: () => res,
    send: (body) => {
      html = body;
      return res;
    },
  };
  await onlineOrders.publicStoreShareMeta(
    { method: 'GET', headers: {}, path: '/p/super-acai', query: {}, hostname: 'loja.exemplo.com' },
    res
  );
  const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(jsonLd.hasMenu.hasMenuSection[0].hasMenuItem[0].offers.price, '20.00');
});

test('publicStoreShareMeta renders Menu JSON-LD and the llms.txt alternate link', async () => {
  seed();
  let html = '';
  const res = {
    set: () => res,
    status: () => res,
    type: () => res,
    setHeader: () => res,
    getHeader: () => undefined,
    on: () => res,
    send: (body) => {
      html = body;
      return res;
    },
  };
  await onlineOrders.publicStoreShareMeta(
    { method: 'GET', headers: {}, path: '/p/super-acai', query: {}, hostname: 'loja.exemplo.com' },
    res
  );
  assert.match(
    html,
    /<link rel="alternate" type="text\/markdown" href="https:\/\/loja\.exemplo\.com\/p\/super-acai\/llms\.txt"/
  );
  const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(jsonLd.hasMenu.hasMenuSection[0].hasMenuItem[0].name, 'Açaí </script> 500ml');
  assert.equal(jsonLd.potentialAction['@type'], 'OrderAction');
});

test('publicStoreShareMeta omits llms.txt alternate link when AI discovery is opted out or store is disabled', async () => {
  for (const patch of [{ aiDiscoveryEnabled: false }, { enabled: false }]) {
    seed();
    Object.assign(store.get('enterprises/ent-1').onlineStore, patch);
    let html = '';
    const res = {
      set: () => res,
      status: () => res,
      type: () => res,
      setHeader: () => res,
      getHeader: () => undefined,
      on: () => res,
      send: (body) => {
        html = body;
        return res;
      },
    };
    await onlineOrders.publicStoreShareMeta(
      { method: 'GET', headers: {}, path: '/p/super-acai', query: {}, hostname: 'loja.exemplo.com' },
      res
    );
    assert.doesNotMatch(html, /rel="alternate" type="text\/markdown"/);
  }
});

test('placeOnlineOrder binds normalized sessionPhoneDigits when confirming an anonymous draft', async () => {
  seed();
  store.set('onlineOrderDrafts/d-anon', { enterpriseId: 'ent-1', status: 'pending' });
  await onlineOrders.placeOnlineOrder.run({
    data: { ...ORDER_DATA, customerPhone: '+55 (91) 98888-7777', draftId: 'd-anon' },
  });
  assert.equal(store.get('onlineOrderDrafts/d-anon').sessionPhoneDigits, '91988887777');

  seed();
  store.set('onlineOrderDrafts/d-bound', {
    enterpriseId: 'ent-1',
    status: 'pending',
    sessionPhoneDigits: '11999990000',
  });
  await onlineOrders.placeOnlineOrder.run({
    data: { ...ORDER_DATA, customerPhone: '+55 (91) 98888-7777', draftId: 'd-bound' },
  });
  assert.equal(store.get('onlineOrderDrafts/d-bound').sessionPhoneDigits, '11999990000');
});

// ----------------------------------------------------------------------
// Task 2: Wallet Loyalty Config, Accrual, Reversal & Checkout Redemption
// ----------------------------------------------------------------------

const LOYALTY_CONFIG = {
  enabled: true,
  stampsGoal: 5,
  reaisPerPoint: 10,
  minOrderValue: 15,
  rewardType: 'discount_fixed',
  rewardValue: 10,
  rewardDescription: 'R$ 10 de desconto',
  walletPassEnabled: true,
  walletCardColor: '#1234AB',
  walletProximityMessage: 'Você está perto da Super Açaí!',
};

test('sanitizeLoyaltyConfig applies wallet defaults, accepts valid values, rejects invalid hex and truncates proximity message', () => {
  const fromNull = onlineOrders.sanitizeLoyaltyConfig(null);
  assert.equal(fromNull.walletPassEnabled, true);
  assert.equal(fromNull.walletCardColor, '#00A76F');
  assert.equal(fromNull.walletProximityMessage, '');

  const fromEmpty = onlineOrders.sanitizeLoyaltyConfig({ enabled: true });
  assert.equal(fromEmpty.walletPassEnabled, true);
  assert.equal(fromEmpty.walletCardColor, '#00A76F');
  assert.equal(fromEmpty.walletProximityMessage, '');

  const custom = onlineOrders.sanitizeLoyaltyConfig({
    enabled: true,
    walletPassEnabled: false,
    walletCardColor: '  #a1B2c3  ',
    walletProximityMessage: '  Passe aqui para ganhar seu selo!  ',
  });
  assert.equal(custom.walletPassEnabled, false);
  assert.equal(custom.walletCardColor, '#a1B2c3');
  assert.equal(custom.walletProximityMessage, 'Passe aqui para ganhar seu selo!');

  for (const badColor of ['red', '#123', '#GGGGGG', '00A76F', '#1234567', 123456]) {
    const out = onlineOrders.sanitizeLoyaltyConfig({ enabled: true, walletCardColor: badColor });
    assert.equal(out.walletCardColor, '#00A76F', `expected fallback for ${String(badColor)}`);
  }

  const longMsg = `  ${'A'.repeat(150)}  `;
  const truncated = onlineOrders.sanitizeLoyaltyConfig({
    enabled: true,
    walletProximityMessage: longMsg,
  });
  assert.equal(truncated.walletProximityMessage.length, 120);
  assert.equal(truncated.walletProximityMessage, 'A'.repeat(120));
});

test('loadStorefrontForSlugInternal exposes wallet loyalty fields on storefront.loyalty', async () => {
  seed();
  store.get('enterprises/ent-1').onlineStore.loyalty = {
    ...LOYALTY_CONFIG,
    walletPassEnabled: false,
    walletCardColor: '#FF5500',
    walletProximityMessage: 'Mostre seu cartão na loja!',
  };
  const { storefront } = await onlineOrders.loadStorefrontForSlugInternal('super-acai');
  assert.equal(storefront.loyalty.walletPassEnabled, false);
  assert.equal(storefront.loyalty.walletCardColor, '#FF5500');
  assert.equal(storefront.loyalty.walletProximityMessage, 'Mostre seu cartão na loja!');
});

test('processLoyaltyOnOrderAccept credits stamps/points idempotently and invokes optional sync hook', async () => {
  seed();
  const enterprise = store.get('enterprises/ent-1');
  enterprise.onlineStore.loyalty = LOYALTY_CONFIG;

  const syncedCalls = [];
  const order = {
    customerName: 'Ana',
    customerPhone: '+55 (91) 98888-7777',
    customerPhoneDigits: '5591988887777',
    total: 35,
  };

  const first = await onlineOrders.processLoyaltyOnOrderAccept({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-1',
    order,
    actorUid: 'u1',
    onCardSynced: async (payload) => syncedCalls.push(payload),
  });
  assert.equal(first.ok, true);
  assert.equal(first.card.stampsCount, 1);
  assert.equal(first.card.pointsBalance, 3);
  assert.equal(syncedCalls.length, 1);
  assert.ok(store.get('platformSecrets/wallet')?.qrHmacSecret);

  const second = await onlineOrders.processLoyaltyOnOrderAccept({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-1',
    order,
    actorUid: 'u1',
    onCardSynced: async (payload) => syncedCalls.push(payload),
  });
  assert.equal(second.ok, true);
  assert.equal(second.alreadyProcessed, true);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').stampsCount, 1);
  assert.equal(syncedCalls.length, 1);
});

test('processLoyaltyOnOrderAccept skips when loyalty is disabled and never throws on ledger error', async () => {
  seed();
  const enterprise = store.get('enterprises/ent-1');
  enterprise.onlineStore.loyalty = { ...LOYALTY_CONFIG, enabled: false };

  const skipped = await onlineOrders.processLoyaltyOnOrderAccept({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-disabled',
    order: { customerPhoneDigits: '91988887777', customerName: 'Ana', total: 50 },
    actorUid: 'u1',
  });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.skipped, true);
  assert.equal(store.has('enterprises/ent-1/loyaltyCards/91988887777'), false);

  enterprise.onlineStore.loyalty = LOYALTY_CONFIG;
  failPaths.add('enterprises/ent-1/loyaltyLedger/online_order_ord-err');
  const errored = await onlineOrders.processLoyaltyOnOrderAccept({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-err',
    order: { customerPhoneDigits: '91988887777', customerName: 'Ana', total: 50 },
    actorUid: 'u1',
  });
  assert.equal(errored.ok, false);
});

test('processLoyaltyOnOrderReject reverses previously earned stamps/points idempotently', async () => {
  seed();
  const enterprise = store.get('enterprises/ent-1');
  enterprise.onlineStore.loyalty = LOYALTY_CONFIG;

  const order = {
    customerName: 'Ana',
    customerPhoneDigits: '91988887777',
    total: 35,
  };
  await onlineOrders.processLoyaltyOnOrderAccept({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-rev',
    order,
    actorUid: 'u1',
  });
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').stampsCount, 1);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').pointsBalance, 3);

  const firstRev = await onlineOrders.processLoyaltyOnOrderReject({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-rev',
    order,
    actorUid: 'u1',
  });
  assert.equal(firstRev.ok, true);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').stampsCount, 0);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').pointsBalance, 0);

  const secondRev = await onlineOrders.processLoyaltyOnOrderReject({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-rev',
    order,
    actorUid: 'u1',
  });
  assert.equal(secondRev.ok, true);
  assert.equal(secondRev.alreadyProcessed, true);
});

test('resolveOnlineOrderLoyaltyRedemption enforces verified phone, available reward, and decrements balance', async () => {
  seed();
  const enterprise = store.get('enterprises/ent-1');
  enterprise.onlineStore.loyalty = LOYALTY_CONFIG;

  // Unauthenticated -> permission-denied
  await assert.rejects(
    onlineOrders.resolveOnlineOrderLoyaltyRedemption({
      firestore: fakeDb,
      enterpriseId: 'ent-1',
      enterprise,
      orderId: 'ord-r1',
      customerPhone: '91988887777',
      subtotal: 22,
      redeemRequested: true,
    }),
    { code: 'permission-denied' }
  );

  // Phone mismatch -> permission-denied
  await assert.rejects(
    onlineOrders.resolveOnlineOrderLoyaltyRedemption({
      firestore: fakeDb,
      enterpriseId: 'ent-1',
      enterprise,
      orderId: 'ord-r2',
      customerPhone: '91988887777',
      subtotal: 22,
      redeemRequested: true,
      auth: { uid: 'c1', token: { phone_number: '+5511999990000' } },
    }),
    { code: 'permission-denied' }
  );

  // Verified phone but rewardsAvailable === 0 -> failed-precondition
  store.set('enterprises/ent-1/loyaltyCards/91988887777', {
    phoneDigits: '91988887777',
    stampsCount: 2,
    pointsBalance: 20,
    completedCycles: 0,
    rewardsAvailable: 0,
    rewardsRedeemed: 0,
  });
  await assert.rejects(
    onlineOrders.resolveOnlineOrderLoyaltyRedemption({
      firestore: fakeDb,
      enterpriseId: 'ent-1',
      enterprise,
      orderId: 'ord-r3',
      customerPhone: '91988887777',
      subtotal: 22,
      redeemRequested: true,
      auth: { uid: 'c1', token: { phone_number: '+5591988887777' } },
    }),
    { code: 'failed-precondition' }
  );

  // Verified phone with reward available -> succeeds and decrements rewardsAvailable
  store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable = 2;
  const redeemed = await onlineOrders.resolveOnlineOrderLoyaltyRedemption({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-r4',
    customerPhone: '(91) 98888-7777',
    subtotal: 22,
    redeemRequested: true,
    auth: { uid: 'c1', token: { phone_number: '+5591988887777' } },
  });
  assert.equal(redeemed.redeemed, true);
  assert.equal(redeemed.loyaltyDiscount, 10);
  assert.equal(redeemed.loyaltyRewardLabel, 'R$ 10 de desconto');
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable, 1);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsRedeemed, 1);

  // MCP verifiedCustomerPhoneDigits option also works without Firebase auth
  const redeemedMcp = await onlineOrders.resolveOnlineOrderLoyaltyRedemption({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-r5',
    customerPhone: '91988887777',
    subtotal: 22,
    redeemRequested: true,
    verifiedCustomerPhoneDigits: '5591988887777',
  });
  assert.equal(redeemedMcp.redeemed, true);
  assert.equal(redeemedMcp.loyaltyDiscount, 10);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable, 0);
});

test('placeOnlineOrder applies loyaltyDiscount when redeemLoyaltyReward is true and rolls back on order write failure', async () => {
  seed();
  store.get('enterprises/ent-1').onlineStore.loyalty = LOYALTY_CONFIG;
  store.set('enterprises/ent-1/loyaltyCards/91988887777', {
    phoneDigits: '91988887777',
    stampsCount: 0,
    pointsBalance: 50,
    completedCycles: 1,
    rewardsAvailable: 1,
    rewardsRedeemed: 0,
  });

  // Successful redemption via placeOnlineOrder
  const result = await onlineOrders.placeOnlineOrder.run({
    auth: { uid: 'c1', token: { phone_number: '+5591988887777' } },
    data: { ...ORDER_DATA, redeemLoyaltyReward: true },
  });
  const savedOrder = orderOf(result);
  assert.equal(savedOrder.subtotal, 22);
  assert.equal(savedOrder.loyaltyDiscount, 10);
  assert.equal(savedOrder.loyaltyRewardRedeemed, true);
  assert.equal(savedOrder.loyaltyRewardLabel, 'R$ 10 de desconto');
  assert.equal(savedOrder.total, 12);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable, 0);

  // Rollback if order write fails after redemption (e.g. concurrent draft confirmation)
  store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable = 1;
  store.set('onlineOrderDrafts/d-race', { enterpriseId: 'ent-1', status: 'pending' });
  let txCount = 0;
  beforeTransaction = () => {
    txCount += 1;
    // 1st transaction is redeemLoyaltyReward; 2nd transaction is draft+order commit
    if (txCount === 2) {
      store.get('onlineOrderDrafts/d-race').status = 'confirming';
    }
  };
  await assert.rejects(
    onlineOrders.placeOnlineOrder.run({
      auth: { uid: 'c1', token: { phone_number: '+5591988887777' } },
      data: { ...ORDER_DATA, draftId: 'd-race', redeemLoyaltyReward: true },
    }),
    { code: 'already-exists', message: 'draft_already_confirmed' }
  );
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable, 1);
});

test('processLoyaltyOnOrderReject refunds redeemed loyalty reward idempotently and triggers wallet sync', async () => {
  seed();
  const enterprise = {
    id: 'ent-1',
    name: 'Açaí da Vila',
    onlineStore: { storeName: 'Açaí da Vila', loyalty: LOYALTY_CONFIG },
  };
  store.set('enterprises/ent-1/loyaltyCards/91988887777', {
    phoneDigits: '91988887777',
    stampsCount: 0,
    pointsBalance: 50,
    completedCycles: 1,
    rewardsAvailable: 1,
    rewardsRedeemed: 0,
  });

  // Customer redeems reward on pending order
  const redeemed = await onlineOrders.resolveOnlineOrderLoyaltyRedemption({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-rej-reward-1',
    customerPhone: '91988887777',
    subtotal: 22,
    redeemRequested: true,
    auth: { uid: 'c1', token: { phone_number: '+5591988887777' } },
  });
  assert.equal(redeemed.redeemed, true);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable, 0);

  let syncCalls = 0;
  const rejectRes = await onlineOrders.processLoyaltyOnOrderReject({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-rej-reward-1',
    order: {
      customerPhoneDigits: '91988887777',
      loyaltyRewardRedeemed: true,
      total: 12,
    },
    actorUid: 'staff-1',
    onCardSynced: async () => {
      syncCalls += 1;
    },
  });
  assert.equal(rejectRes.rewardRestored, true);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable, 1);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsRedeemed, 0);
  assert.equal(syncCalls, 1);

  // Repeat reject must be idempotent and NOT double-refund
  const repeatRes = await onlineOrders.processLoyaltyOnOrderReject({
    firestore: fakeDb,
    enterpriseId: 'ent-1',
    enterprise,
    orderId: 'ord-rej-reward-1',
    order: {
      customerPhoneDigits: '91988887777',
      loyaltyRewardRedeemed: true,
      total: 12,
    },
    actorUid: 'staff-1',
    onCardSynced: async () => {
      syncCalls += 1;
    },
  });
  assert.equal(repeatRes.rewardRestored, false);
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable, 1);
  assert.equal(syncCalls, 1);
});

test('placeOnlineOrder does not consume loyalty reward when table is disabled', async () => {
  seed();
  store.get('enterprises/ent-1').onlineStore.loyalty = LOYALTY_CONFIG;
  store.set('enterprises/ent-1/tables/tbl-1', {
    number: '1',
    qrCodeSlug: 'mesa-1',
    active: true,
    acceptingOrders: false,
  });
  store.set('enterprises/ent-1/loyaltyCards/91988887777', {
    phoneDigits: '91988887777',
    stampsCount: 0,
    pointsBalance: 50,
    completedCycles: 1,
    rewardsAvailable: 1,
    rewardsRedeemed: 0,
  });

  await assert.rejects(
    onlineOrders.placeOnlineOrder.run({
      auth: { uid: 'c1', token: { phone_number: '+5591988887777' } },
      data: {
        ...ORDER_DATA,
        deliveryType: 'table',
        tableCode: 'mesa-1',
        redeemLoyaltyReward: true,
      },
    }),
    { code: 'failed-precondition', message: 'table_disabled' }
  );

  // Reward must remain untouched
  assert.equal(store.get('enterprises/ent-1/loyaltyCards/91988887777').rewardsAvailable, 1);
});
