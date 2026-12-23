const test = require('node:test');
const assert = require('node:assert/strict');

const {
  renderRobotsTxt,
  renderPlatformLlmsTxt,
  renderPlatformLlmsFullTxt,
  renderStoreLlmsTxt,
  renderSitemapXml,
  buildMcpServerCard,
} = require('./discovery-domain');

const BASE_URL = 'https://cardapio.exemplo.com.br';

const SAMPLE_STORES = [
  {
    slug: 'super-acai',
    enabled: true,
    aiDiscoveryEnabled: true,
    mcpOrderingEnabled: true,
    storeName: 'Super Açaí',
    city: 'Belém',
    state: 'PA',
    description: 'Açaí artesanal e cremes',
    categories: ['Açaí', 'Cremes'],
    topProducts: [{ name: 'Açaí 500ml', price: 22, category: 'Açaí' }],
    acceptDelivery: true,
    acceptPickup: true,
    minOrderAmount: 20,
    deliveryFeeFrom: 6,
    updatedAt: '2026-12-23T12:00:00.000Z',
  },
  {
    slug: 'loja-oculta',
    enabled: true,
    aiDiscoveryEnabled: false,
    storeName: 'Loja Oculta',
    updatedAt: '2026-12-23T12:00:00.000Z',
  },
];

test('renderRobotsTxt allows AI bots and points to sitemap', () => {
  const txt = renderRobotsTxt(BASE_URL);
  assert.match(txt, /User-agent: OAI-SearchBot/);
  assert.match(txt, /User-agent: PerplexityBot/);
  assert.match(txt, /Disallow: \/dashboard\//);
  assert.match(txt, /Sitemap: https:\/\/cardapio\.exemplo\.com\.br\/sitemap\.xml/);
});

test('renderPlatformLlmsTxt filters out stores with aiDiscoveryEnabled === false', () => {
  const md = renderPlatformLlmsTxt({ baseUrl: BASE_URL, stores: SAMPLE_STORES });
  assert.match(md, /Super Açaí/);
  assert.match(md, /\/p\/super-acai\/llms\.txt/);
  assert.match(md, /POST https:\/\/cardapio\.exemplo\.com\.br\/mcp/);
  assert.doesNotMatch(md, /Loja Oculta/);
});

test('renderPlatformLlmsFullTxt lists topProducts for active stores', () => {
  const md = renderPlatformLlmsFullTxt({ baseUrl: BASE_URL, stores: SAMPLE_STORES });
  assert.match(md, /Açaí 500ml/);
  assert.match(md, /R\$ 22,00/);
  assert.doesNotMatch(md, /Loja Oculta/);
});

test('renderStoreLlmsTxt outputs categories, promo price, complements and MCP instructions', () => {
  const md = renderStoreLlmsTxt({
    baseUrl: BASE_URL,
    slug: 'super-acai',
    store: {
      storeName: 'Super Açaí',
      description: 'Açaí puro',
      isOpen: true,
      estimatedMinutes: 35,
      minOrderAmount: 20,
      deliveryFee: 6,
      acceptDelivery: true,
      acceptPickup: true,
      paymentMethodsOnDelivery: ['pix', 'cash'],
      acceptOnlinePix: true,
      loyalty: { enabled: true, stampsGoal: 10, rewardDescription: '1 Açaí 300ml grátis' },
      categoryOrder: ['Açaí'],
      products: [
        {
          id: 'prod-1',
          name: 'Açaí 500ml',
          category: 'Açaí',
          salePrice: 19.9,
          originalPrice: 24.9,
          promoActive: true,
          description: 'Cremoso',
        },
      ],
      complementGroups: [
        {
          id: 'grp-1',
          name: 'Adicionais',
          productIds: ['prod-1'],
          minSelect: 0,
          maxSelect: 3,
          options: [{ id: 'opt-1', name: 'Granola', price: 3 }],
        },
      ],
    },
  });

  assert.match(md, /# Super Açaí/);
  assert.match(md, /Aberta agora/);
  assert.match(md, /prod-1/);
  assert.match(md, /de R\$ 24,90 por R\$ 19,90/);
  assert.match(md, /Adicionais \(min 0, máx 3\): Granola \(\+R\$ 3,00\)/);
  assert.match(md, /prepare_reorder_draft/);
});

test('renderSitemapXml escapes XML characters and excludes opt-out stores', () => {
  const xml = renderSitemapXml({ baseUrl: BASE_URL, stores: SAMPLE_STORES });
  assert.match(xml, /<loc>https:\/\/cardapio\.exemplo\.com\.br\/p\/super-acai<\/loc>/);
  assert.match(xml, /<loc>https:\/\/cardapio\.exemplo\.com\.br\/p\/super-acai\/llms\.txt<\/loc>/);
  assert.match(xml, /<loc>https:\/\/cardapio\.exemplo\.com\.br\/s\/super-acai<\/loc>/);
  assert.doesNotMatch(xml, /loja-oculta/);
});

test('buildMcpServerCard returns streamable-http endpoint metadata', () => {
  const card = buildMcpServerCard({ baseUrl: BASE_URL });
  assert.equal(card.transport, 'streamable-http');
  assert.equal(card.endpoint, `${BASE_URL}/mcp`);
  assert.ok(card.tools.includes('prepare_reorder_draft'));
});