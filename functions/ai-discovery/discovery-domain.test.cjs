const test = require('node:test');
const assert = require('node:assert/strict');

const {
  renderRobotsTxt,
  renderPlatformLlmsTxt,
  renderPlatformLlmsFullTxt,
  renderStoreLlmsTxt,
  renderSitemapXml,
  buildMcpServerCard,
  sanitizeMdInline,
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
  {
    slug: 'loja-desativada',
    enabled: false,
    aiDiscoveryEnabled: true,
    storeName: 'Loja Desativada',
    updatedAt: '2026-12-23T12:00:00.000Z',
  },
];

const NAMED_BOTS = [
  'OAI-SearchBot',
  'GPTBot',
  'Google-Extended',
  'PerplexityBot',
  'ClaudeBot',
  'Applebot',
];

test('sanitizeMdInline collapses whitespace and escapes markdown brackets', () => {
  assert.equal(sanitizeMdInline('  linha\r\ncom\ttab  '), 'linha com tab');
  assert.equal(sanitizeMdInline('nome [especial]'), 'nome \\[especial\\]');
});

test('renderRobotsTxt repeats Disallow rules inside every named AI bot group', () => {
  const txt = renderRobotsTxt(BASE_URL);
  assert.match(txt, /User-agent: \*\nAllow: \/p\//);
  assert.match(txt, /Disallow: \/dashboard\//);
  assert.match(txt, /Disallow: \/auth\//);
  assert.match(txt, /Sitemap: https:\/\/cardapio\.exemplo\.com\.br\/sitemap\.xml/);

  NAMED_BOTS.forEach((bot) => {
    const blockRe = new RegExp(
      `User-agent: ${bot}\\nAllow: \\/\\nDisallow: \\/dashboard\\/\\nDisallow: \\/auth\\/`,
      'm'
    );
    assert.match(txt, blockRe, `expected Disallow rules under ${bot}`);
  });
});

test('renderPlatformLlmsTxt filters aiDiscovery off and enabled: false stores', () => {
  const md = renderPlatformLlmsTxt({ baseUrl: BASE_URL, stores: SAMPLE_STORES });
  assert.match(md, /Super Açaí/);
  assert.match(md, /\/p\/super-acai\/llms\.txt/);
  assert.doesNotMatch(md, /Loja Oculta/);
  assert.doesNotMatch(md, /Loja Desativada/);
});

test('renderPlatformLlmsTxt uses slug when storeName is missing', () => {
  const md = renderPlatformLlmsTxt({
    baseUrl: BASE_URL,
    stores: [{ slug: 'só-slug', enabled: true, aiDiscoveryEnabled: true }],
  });
  assert.match(md, /\[só-slug\]/);
});

test('renderPlatformLlmsFullTxt lists topProducts, modalities, and respects filters', () => {
  const md = renderPlatformLlmsFullTxt({ baseUrl: BASE_URL, stores: SAMPLE_STORES });
  assert.match(md, /Açaí 500ml/);
  assert.match(md, /R\$ 22,00/);
  assert.match(md, /Modalidades: Delivery, Retirada/);
  assert.doesNotMatch(md, /Loja Oculta/);
  assert.doesNotMatch(md, /Loja Desativada/);
});

test('renderStoreLlmsTxt: minSelections/maxSelections, same_price, combo, deduped categories, sanitized text', () => {
  const md = renderStoreLlmsTxt({
    baseUrl: BASE_URL,
    slug: 'super-acai',
    store: {
      storeName: 'Super\r\nAçaí',
      description: 'Linha\nnova',
      isOpen: true,
      estimatedMinutes: 35,
      minOrderAmount: 20,
      deliveryFee: 6,
      acceptDelivery: true,
      acceptPickup: true,
      paymentMethodsOnDelivery: ['pix', 'cash'],
      acceptOnlinePix: true,
      loyalty: { enabled: true, stampsGoal: 10, rewardDescription: '1 Açaí 300ml grátis' },
      categoryOrder: ['Açaí', 'Açaí', 'Combos'],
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
        {
          id: 'prod-combo',
          name: 'Combo Família',
          category: 'Combos',
          salePrice: 49.9,
          isCombo: true,
          comboItems: [
            { productId: 'p-a', productName: 'Açaí 1L', qty: 2 },
            { productId: 'p-b', productName: 'Granola 200g', qty: 1 },
          ],
        },
      ],
      complementGroups: [
        {
          id: 'grp-legacy',
          name: 'Tamanho',
          productIds: ['prod-1'],
          minSelect: 1,
          maxSelect: 1,
          options: [{ id: 'opt-1', name: 'Grande', price: 0 }],
        },
        {
          id: 'grp-same-price',
          name: 'Adicionais',
          productIds: ['prod-1'],
          minSelections: 0,
          maxSelections: 3,
          pricingMode: 'same_price',
          uniformPrice: 4.5,
          options: [
            { id: 'opt-g', name: 'Granola', price: 99 },
            { id: 'opt-h', name: 'Leite Ninho', price: 99 },
          ],
        },
      ],
    },
  });

  assert.match(md, /# Super Açaí/);
  assert.match(md, /> Linha nova/);
  assert.match(md, /Aberta agora/);
  assert.match(md, /prod-1/);
  assert.match(md, /de R\$ 24,90 por R\$ 19,90/);
  assert.match(md, /Tamanho \(min 1, máx 1\): Grande/);
  assert.match(md, /Adicionais \(min 0, máx 3\): Granola \(\+R\$ 4,50\), Leite Ninho \(\+R\$ 4,50\)/);
  assert.match(md, /Combo inclui: 2x Açaí 1L/);
  assert.match(md, /Combo inclui: 1x Granola 200g/);
  assert.match(md, /prepare_reorder_draft/);

  const categoryHeaders = md.match(/^### .+/gm) || [];
  const acaiHeaders = categoryHeaders.filter((h) => h === '### Açaí');
  assert.equal(acaiHeaders.length, 1, 'categoryOrder duplicates must collapse to one Açaí section');
});

test('renderSitemapXml escapes ampersand and less-than in loc URLs', () => {
  const xml = renderSitemapXml({
    baseUrl: BASE_URL,
    stores: [
      {
        slug: 'foo&bar<baz',
        enabled: true,
        aiDiscoveryEnabled: true,
        storeName: 'Test',
        updatedAt: '2026-01-01',
      },
    ],
  });
  assert.match(xml, /<loc>https:\/\/cardapio\.exemplo\.com\.br\/p\/foo&amp;bar&lt;baz<\/loc>/);
  assert.doesNotMatch(xml, /loja-oculta/);
  assert.doesNotMatch(xml, /loja-desativada/);
});

test('renderSitemapXml excludes aiDiscovery off and enabled: false stores', () => {
  const xml = renderSitemapXml({ baseUrl: BASE_URL, stores: SAMPLE_STORES });
  assert.match(xml, /<loc>https:\/\/cardapio\.exemplo\.com\.br\/p\/super-acai<\/loc>/);
  assert.doesNotMatch(xml, /loja-oculta/);
  assert.doesNotMatch(xml, /loja-desativada/);
});

test('buildMcpServerCard returns streamable-http endpoint metadata', () => {
  const card = buildMcpServerCard({ baseUrl: BASE_URL });
  assert.equal(card.transport, 'streamable-http');
  assert.equal(card.endpoint, `${BASE_URL}/mcp`);
  assert.ok(card.tools.includes('prepare_reorder_draft'));
});