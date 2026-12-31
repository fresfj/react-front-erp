const test = require('node:test');
const assert = require('node:assert/strict');

const {
  phoneDigits,
  phonesMatch,
  hashClaimToken,
  isCompleteTablePhone,
  matchPublicTableSession,
  listClaimableSessions,
  evaluateClaimAttempt,
  matchTableSessionForQrOrder,
  evaluateTableFulfillmentTransition,
  publicTableChargeTotals,
  normalizeSearchText,
  sanitizeAiDiscoveryFlags,
  computeEffectiveProductPrice,
  buildPublicStoreIndexSummary,
  buildStoreMenuJsonLd,
} = require('./online-orders-domain');

test('normalizeSearchText removes accents and extra whitespace', () => {
  assert.equal(normalizeSearchText('  Super Açaí — Belém  '), 'super acai belem');
});

test('sanitizeAiDiscoveryFlags defaults both flags to true (opt-out)', () => {
  assert.deepEqual(sanitizeAiDiscoveryFlags({}), {
    aiDiscoveryEnabled: true,
    mcpOrderingEnabled: true,
  });
  assert.deepEqual(
    sanitizeAiDiscoveryFlags({ aiDiscoveryEnabled: false, mcpOrderingEnabled: false }),
    { aiDiscoveryEnabled: false, mcpOrderingEnabled: false }
  );
});

test('computeEffectiveProductPrice applies fixed and percent promotions', () => {
  assert.deepEqual(
    computeEffectiveProductPrice({
      salePrice: 22,
      promoActive: true,
      discountType: 'percent',
      discountValue: 10,
    }),
    { basePrice: 22, effectivePrice: 19.8 }
  );
  assert.deepEqual(
    computeEffectiveProductPrice({
      salePrice: 22,
      promoActive: true,
      discountType: 'fixed',
      discountValue: 5,
    }),
    { basePrice: 22, effectivePrice: 17 }
  );
  assert.deepEqual(computeEffectiveProductPrice({ salePrice: 22, promoActive: false }), {
    basePrice: 22,
    effectivePrice: 22,
  });
});

test('buildPublicStoreIndexSummary uses effective promotional price in topProducts', () => {
  const summary = buildPublicStoreIndexSummary({
    enterpriseId: 'ent-1',
    slug: 'promo-store',
    enterprise: { tradeName: 'Loja Promo' },
    onlineStore: { enabled: true },
    products: [
      {
        name: 'Combo',
        category: 'Combos',
        salePrice: 50,
        promoActive: true,
        discountType: 'fixed',
        discountValue: 10,
        active: true,
        showOnline: true,
      },
    ],
  });
  assert.equal(summary.topProducts[0].price, 40);
});

test('buildPublicStoreIndexSummary extracts categories, topProducts and normalized search fields', () => {
  const summary = buildPublicStoreIndexSummary({
    enterpriseId: 'ent-1',
    slug: 'super-acai',
    enterprise: {
      tradeName: 'Super Açaí',
      city: 'Belém',
      state: 'PA',
      neighborhood: 'Nazaré',
    },
    onlineStore: {
      enabled: true,
      description: 'O melhor açaí artesanal da cidade',
      acceptDelivery: true,
      acceptPickup: true,
      defaultDeliveryFee: 6,
      minOrderAmount: 20,
    },
    products: [
      { id: 'p1', name: 'Açaí 500ml', category: 'Açaí', salePrice: 22, featured: true, active: true, showOnline: true },
      { id: 'p2', name: 'Creme de Cupuaçu', category: 'Cremes', salePrice: 18, active: true, showOnline: true },
      { id: 'p3', name: 'Insumo Interno', category: 'Insumos', type: 'raw', salePrice: 0, active: true, showOnline: false },
    ],
    updatedAt: '2026-12-23T12:00:00.000Z',
  });

  assert.equal(summary.slug, 'super-acai');
  assert.equal(summary.storeNameNormalized, 'super acai');
  assert.equal(summary.cityNormalized, 'belem');
  assert.equal(summary.aiDiscoveryEnabled, true);
  assert.equal(summary.mcpOrderingEnabled, true);
  assert.deepEqual(summary.categories, ['Açaí', 'Cremes']);
  assert.equal(summary.topProducts.length, 2);
  assert.equal(summary.topProducts[0].name, 'Açaí 500ml');
  assert.equal(summary.deliveryFeeFrom, 6);
});

test('buildStoreMenuJsonLd includes Menu, MenuSection, MenuItem and OrderAction', () => {
  const jsonLd = buildStoreMenuJsonLd({
    storeName: 'Super Açaí',
    description: 'Açaí artesanal',
    canonicalUrl: 'https://loja.exemplo.com/p/super-acai',
    products: [
      { id: 'p1', name: 'Açaí 500ml', category: 'Açaí', salePrice: 22, description: 'Puro' },
      { id: 'p2', name: 'Guaraná', category: 'Bebidas', salePrice: 6 },
    ],
    isOpen: true,
  });

  assert.equal(jsonLd['@type'], 'FoodEstablishment');
  assert.equal(jsonLd.hasMenu['@type'], 'Menu');
  assert.equal(jsonLd.hasMenu.hasMenuSection.length, 2);
  assert.equal(jsonLd.hasMenu.hasMenuSection[0].hasMenuItem[0]['@type'], 'MenuItem');
  assert.equal(jsonLd.potentialAction['@type'], 'OrderAction');
  assert.match(jsonLd.potentialAction.target.urlTemplate, /utm_source=search_action/);
});

test('buildStoreMenuJsonLd Offer.price reflects promotional effective price', () => {
  const jsonLd = buildStoreMenuJsonLd({
    storeName: 'Loja Promo',
    description: 'Promos',
    canonicalUrl: 'https://loja.exemplo.com/p/promo',
    products: [
      {
        name: 'Combo',
        category: 'Combos',
        salePrice: 50,
        promoActive: true,
        discountType: 'percent',
        discountValue: 20,
      },
    ],
    isOpen: true,
  });
  const offer = jsonLd.hasMenu.hasMenuSection[0].hasMenuItem[0].offers;
  assert.equal(offer.price, '40.00');
});

test('public table status without phone and token matches nothing', () => {
  const sessions = [
    { id: 's1', status: 'open', customerPhone: '91988887777', claimTokenHash: 'abc' },
  ];
  assert.equal(matchPublicTableSession(sessions, {}), null);
});

test('public table status matches phone of that comanda only', () => {
  const sessions = [
    { id: 'a', status: 'open', customerPhone: '91988887777' },
    { id: 'b', status: 'open', customerPhone: '91977776666' },
  ];
  assert.equal(matchPublicTableSession(sessions, { customerPhone: '(91) 98888-7777' }).id, 'a');
});

test('public table status matches claim token hash', () => {
  const hash = hashClaimToken('token-a');
  const sessions = [{ id: 'a', status: 'open', claimTokenHash: hash, customerPhone: '91988887777' }];
  assert.equal(matchPublicTableSession(sessions, { claimTokenHash: hash }).id, 'a');
  assert.equal(matchPublicTableSession(sessions, { claimTokenHash: hashClaimToken('other') }), null);
});

test('claimable list hides sessions that already have a phone', () => {
  const rows = listClaimableSessions([
    { id: 'u', status: 'open', customerName: 'Joao', orderIds: ['o1'] },
    { id: 'p', status: 'open', customerName: 'Maria', customerPhone: '91988887777', orderIds: [] },
  ]);
  assert.deepEqual(rows, [{ id: 'u', customerName: 'Joao', orderCount: 1 }]);
});

test('claim succeeds for unclaimed session and second claim is already-exists', () => {
  const session = { id: 'u', tableId: 't1', status: 'open', customerName: 'Joao' };
  assert.deepEqual(
    evaluateClaimAttempt({
      session,
      tableId: 't1',
      customerName: 'Joao',
      customerPhone: '91988887777',
      openSessions: [session],
    }),
    { ok: true }
  );
  assert.deepEqual(
    evaluateClaimAttempt({
      session: { ...session, customerPhone: '91988887777', claimTokenHash: 'x' },
      tableId: 't1',
      customerName: 'Joao',
      customerPhone: '91977776666',
      openSessions: [],
    }),
    { ok: false, code: 'already-exists' }
  );
});

test('QR order matches only by phone, never by name alone', () => {
  const openSessions = [{ id: 's1', status: 'open', customerName: 'Joao' }];
  assert.equal(matchTableSessionForQrOrder(openSessions, '91988887777'), null);
  assert.equal(
    matchTableSessionForQrOrder(
      [{ id: 's1', status: 'open', customerName: 'Joao', customerPhone: '91988887777' }],
      '(91) 98888-7777'
    ).id,
    's1'
  );
});

test('public charge totals add 10 percent', () => {
  assert.deepEqual(publicTableChargeTotals(83.6), {
    subtotal: 83.6,
    serviceFeeAmount: 8.36,
    total: 91.96,
  });
});

test('complete table phone accepts 10 or 11 digits', () => {
  assert.equal(isCompleteTablePhone('(91) 8888-7777'), true);
  assert.equal(isCompleteTablePhone('(91) 98888-7777'), true);
  assert.equal(isCompleteTablePhone('1199'), false);
  assert.equal(phoneDigits('(91) 98888-7777'), '91988887777');
  assert.equal(phonesMatch('91988887777', '5591988887777'), true);
});

test('phonesMatch requires exact national digits after normalize', () => {
  assert.equal(phonesMatch('91988887777', '81988887777'), false);
  assert.equal(phonesMatch('91988887777', '1988887777'), false);
  assert.equal(phonesMatch('5591988887777', '91988887777'), true);
});

test('isCompleteTablePhone accepts 55 prefix when 12 or 13 digits', () => {
  assert.equal(isCompleteTablePhone('5591988887777'), true);
  assert.equal(isCompleteTablePhone('559188887777'), true);
});

test('claimable list excludes hashed sessions without phone', () => {
  const rows = listClaimableSessions([
    { id: 'h', status: 'open', customerName: 'Ana', claimTokenHash: 'abc', orderIds: [] },
    { id: 'u', status: 'open', customerName: 'Joao', orderIds: ['o1'] },
  ]);
  assert.deepEqual(rows, [{ id: 'u', customerName: 'Joao', orderCount: 1 }]);
});

test('claim on hashed session without phone returns already-exists', () => {
  assert.deepEqual(
    evaluateClaimAttempt({
      session: { id: 'h', tableId: 't1', status: 'open', customerName: 'Ana', claimTokenHash: 'x' },
      tableId: 't1',
      customerName: 'Ana',
      customerPhone: '91988887777',
      openSessions: [],
    }),
    { ok: false, code: 'already-exists' }
  );
});

test('table ready to delivered is allowed', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'ready' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table preparing to delivered is allowed as waiter override', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'preparing' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table accepted to delivered is allowed as waiter override', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'accepted' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table out_for_delivery to delivered is allowed as waiter override', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'out_for_delivery' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table already delivered is idempotent', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'delivered' },
      'delivered'
    ),
    { ok: true, action: 'idempotent' }
  );
});

test('table out_for_delivery is denied', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'ready' },
      'out_for_delivery'
    ),
    { ok: false, code: 'failed-precondition' }
  );
});

test('delivery ready to delivered stays allowed', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'delivery', fulfillmentStatus: 'ready' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table preparing to ready stays allowed', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'preparing' },
      'ready'
    ),
    { ok: true, action: 'update' }
  );
});
