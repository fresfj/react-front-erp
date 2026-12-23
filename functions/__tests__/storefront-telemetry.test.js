const test = require('node:test');
const assert = require('node:assert/strict');

const {
  sanitizeSlug,
  getBrazilDateKey,
  sanitizeProductId,
  aggregateStorefrontEvents,
  buildDailyIncrementPayload,
} = require('../storefront-telemetry');

test('getBrazilDateKey uses America/Sao_Paulo date boundary', () => {
  // 2026-12-24T01:30:00Z is 2026-12-23 22:30 in Sao Paulo (UTC-3)
  const lateNightBr = new Date('2026-12-24T01:30:00.000Z');
  assert.equal(getBrazilDateKey(lateNightBr), '2026-12-23');
});

test('sanitizeSlug and sanitizeProductId reject unsafe characters', () => {
  assert.equal(sanitizeSlug(' Minha-Loja-01 '), 'minha-loja-01');
  assert.equal(sanitizeSlug('../etc/passwd'), '');
  assert.equal(sanitizeProductId('prod_ABC-123'), 'prod_ABC-123');
  assert.equal(sanitizeProductId('prod.injected.field'), '');
  assert.equal(sanitizeProductId(''), '');
});

test('aggregateStorefrontEvents consolidates valid events and ignores unknown or invalid ones', () => {
  const agg = aggregateStorefrontEvents([
    { type: 'menu_view', isNewSession: true },
    { type: 'menu_view', isNewSession: false },
    { type: 'product_view', productId: 'p1' },
    { type: 'product_view', productId: 'p1' },
    { type: 'product_view', productId: 'bad.id' },
    { type: 'add_to_cart', productId: 'p1', qty: 3 },
    { type: 'add_to_cart', productId: 'p2', qty: 500 }, // clamped to 99
    { type: 'checkout_start' },
    { type: 'unknown_event' },
    null,
  ]);

  assert.equal(agg.acceptedCount, 7);
  assert.deepEqual(agg.totals, {
    menuViews: 2,
    uniqueSessions: 1,
    productViews: 2,
    addToCartCount: 2,
    checkoutStarts: 1,
    ordersPlaced: 0,
  });
  assert.deepEqual(agg.products, {
    p1: { views: 2, addToCart: 1, qtyAdded: 3, orders: 0 },
    p2: { views: 0, addToCart: 1, qtyAdded: 99, orders: 0 },
  });
});

test('aggregateStorefrontEvents caps batch size at 50 events', () => {
  const batch = Array.from({ length: 80 }, () => ({ type: 'checkout_start' }));
  const agg = aggregateStorefrontEvents(batch);
  assert.equal(agg.acceptedCount, 50);
  assert.equal(agg.totals.checkoutStarts, 50);
});

test('buildDailyIncrementPayload omits zero fields and builds nested product increments', () => {
  const agg = aggregateStorefrontEvents([
    { type: 'menu_view', isNewSession: true },
    { type: 'product_view', productId: 'p1' },
    { type: 'add_to_cart', productId: 'p1', qty: 2 },
  ]);

  const payload = buildDailyIncrementPayload(
    agg,
    '2026-12-23',
    '2026-12-23T15:00:00.000Z',
    (n) => ({ __inc: n })
  );

  assert.deepEqual(payload, {
    date: '2026-12-23',
    updatedAt: '2026-12-23T15:00:00.000Z',
    menuViews: { __inc: 1 },
    uniqueSessions: { __inc: 1 },
    productViews: { __inc: 1 },
    addToCartCount: { __inc: 1 },
    products: {
      p1: {
        views: { __inc: 1 },
        addToCart: { __inc: 1 },
        qtyAdded: { __inc: 2 },
      },
    },
  });
});
