const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeSearchText,
  sanitizeAiDiscoveryFlags,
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
