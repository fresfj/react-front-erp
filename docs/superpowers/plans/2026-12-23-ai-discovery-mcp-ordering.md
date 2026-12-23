# Descoberta por IA (`llms.txt` / AEO) & Servidor MCP Remoto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tornar todas as lojas online multi-tenant (`/p/:slug/*`) descobríveis por motores de busca e agentes de IA (`/robots.txt`, `/llms.txt`, `/llms-full.txt`, `/p/:slug/llms.txt`, `/sitemap.xml`, Schema.org `Menu`/`OrderAction`, WebMCP) e habilitadas para busca, recompra do último pedido e envio de pedidos via servidor MCP remoto stateless (`POST /mcp`) com confirmação híbrida (link 1-clique `?draft=` + OTP WhatsApp).

**Architecture:** Consolidamos todos os endpoints HTTP públicos de descoberta e o servidor MCP Streamable HTTP JSON-RPC 2.0 em **1 único container Cloud Functions v2 (`aiGatewayHttp`)** e registramos `getOnlineOrderDraft` no router consolidado **`erpActions`** (preservando cota de CPU em `us-central1`). O `publicStoreIndex/{slug}` passa a guardar resumo enxuto de descoberta (zero N+1 em `enterprises/*/products`), e 4 coleções server-only (`onlineOrderDrafts`, `mcpOtpChallenges`, `mcpCustomerSessions`, `mcpRateLimits`) blindam PII, rate limits e idempotência de pedidos.

**Tech Stack:** Firebase Cloud Functions v2 (Node 22 CommonJS, `firebase-admin`, `crypto` built-in), Firestore, Evolution API (WhatsApp já existente em `functions/whatsapp/`), Vite 5 + React 18 + TypeScript + MUI 5 + Zod + Vitest + Node `node --test`, AWS Amplify Hosting (Rewrites 200).

## Global Constraints

- Spec de referência: `docs/superpowers/specs/2026-12-23-ai-discovery-mcp-ordering-design.md` (commit `d6bd7e8`).
- Stack 100% Firebase (Auth + Firestore + Functions v2 + Storage) + SPA Vite no AWS Amplify (Node `>=24.12.0` no front, Node `22` em `functions/`).
- Consolidar HTTP em **1 container (`aiGatewayHttp`)** (`maxInstances: 2, memory: '256MiB', concurrency: 80, cors: true`) e novas callables no router **`erpActions`** (`functions/index.js`).
- `firestore.rules` canônico somente neste repositório; coleções técnicas (`onlineOrderDrafts`, `mcpOtpChallenges`, `mcpCustomerSessions`, `mcpRateLimits`) sempre `allow read, write: if false;`.
- Idioma padrão da UI: Português Brasil (`pt`), com chaves obrigatórias em `src/locales/langs/{pt,en,es}/common.json`.
- Loading na vitrine pública: sempre `<Skeleton animation="wave" />`, nunca spinner full-page.
- Qualidade de código obrigatória em todo arquivo `.ts`/`.tsx`: `./node_modules/.bin/eslint --fix`, `./node_modules/.bin/eslint --max-warnings=0`, `./node_modules/.bin/tsc --noEmit`, `yarn vitest run` e `node --test` nas functions.
- Nenhum segredo hardcoded; usar `PUBLIC_STOREFRONT_BASE_URL` de `process.env`.

---

## File Map

| Arquivo | Ação | Responsabilidade |
|---------|------|------------------|
| `functions/online-orders-domain.js` | Create | Helpers puros compartilhados (`buildPublicStoreIndexSummary`, `normalizeSearchText`, `computeEffectiveProductPrice`, `buildMenuJsonLd`, `sanitizeAiConfig`) |
| `functions/online-orders-domain.test.cjs` | Create | Testes unitários do resumo de índice e helpers compartilhados |
| `functions/online-orders.js` | Modify | Persistir `aiDiscoveryEnabled`, `mcpOrderingEnabled` e resumo em `publicStoreIndex/{slug}`; aceitar `orderSource: 'mcp_agent'` e `draftId` opcional; enriquecer `publicStoreShareMeta` com `hasMenu` + `OrderAction` |
| `firestore.rules` | Modify | Bloqueio `allow read, write: if false;` nas 4 coleções server-only |
| `functions/ai-discovery/discovery-domain.js` | Create | Renderizadores puros de `robots.txt`, `llms.txt`, `llms-full.txt`, `/p/:slug/llms.txt`, `sitemap.xml`, `server-card.json` |
| `functions/ai-discovery/discovery-domain.test.cjs` | Create | Testes unitários dos renderizadores AEO |
| `functions/ai-discovery/discovery-service.js` | Create | Leituras Firestore + montagem das respostas HTTP com `Cache-Control` |
| `public/robots.txt` | Create | Fallback estático sem domínio hardcoded |
| `functions/mcp/mcp-auth-otp.js` | Create | Geração/hash SHA-256 de OTP, rate limit, envio WhatsApp e sessões temporárias |
| `functions/mcp/mcp-auth-otp.test.cjs` | Create | Testes unitários de OTP, tentativas, expiração e escopo |
| `functions/mcp/order-drafts.js` | Create | `createOrderDraft`, `prepareReorderDraft` (revalidação viva), `confirmOrderFromDraft` (transação idempotente) e `getOnlineOrderDraft` (`erpActions`) |
| `functions/mcp/order-drafts.test.cjs` | Create | Testes unitários de recompra e idempotência |
| `functions/mcp/mcp-protocol.js` | Create | Dispatch stateless JSON-RPC 2.0 Streamable HTTP (`initialize`, `tools/*`, `resources/*`, `ping`) |
| `functions/mcp/mcp-protocol.test.cjs` | Create | Testes unitários do protocolo MCP |
| `functions/mcp/mcp-tools.js` | Create | JSON Schema + execução das 10 tools MCP |
| `functions/ai-gateway.js` | Create | Entrypoint único `aiGatewayHttp` + export dos handlers `erpActions` |
| `functions/index.js` | Modify | Exportar `aiGatewayHttp` e registrar `orderDrafts.handlers` em `ERP_ACTION_HANDLERS` |
| `src/sections/public-store/public-store-seo-head.tsx` | Modify | Enriquecer JSON-LD (`hasMenu`, `servesCuisine`, `OrderAction`) + `<link rel="alternate" type="text/markdown">` + exportar `PublicProductSeoHead` |
| `src/sections/public-store/use-storefront-webmcp.ts` | Create | Hook defensivo `navigator.modelContext` (WebMCP) |
| `src/sections/public-store/view/public-product-detail-view.tsx` | Modify | Renderizar `PublicProductSeoHead` com JSON-LD `@type: Product` |
| `src/sections/public-store/view/public-storefront-view.tsx` | Modify | Conectar `useStorefrontWebMcp` + atributos `data-ai-action` |
| `src/sections/public-store/__tests__/public-store-seo.test.ts` | Create | Testes Vitest de JSON-LD `Menu`/`OrderAction`/`Product` |
| `src/sections/public-store/__tests__/use-storefront-webmcp.test.ts` | Create | Testes Vitest do hook WebMCP |
| `src/api/firestore/platform.ts` | Modify | Adicionar `aiDiscoveryEnabled?` e `mcpOrderingEnabled?` em `OnlineStoreConfig` |
| `src/api/firestore/online-orders.ts` | Modify | Adicionar `'mcp_agent'` em `OnlineOrderSource`, tipo `OnlineOrderDraft`, callable `getOnlineOrderDraftCf` e `draftId?` em `placeOnlineOrderCf` |
| `src/sections/public-store/public-order-draft.ts` | Create | Helper puro para converter `OnlineOrderDraft` em `PublicCartLine[]` |
| `src/sections/public-store/__tests__/public-order-draft.test.ts` | Create | Testes Vitest de hidratação de rascunho |
| `src/sections/public-store/view/public-checkout-view.tsx` | Modify | Hidratação `?draft=<draftId>` com `<Skeleton>`, banner IA, `warnings[]` e envio de `draftId` no checkout |
| `src/sections/pos/online-order-kanban/online-order-kanban-card.tsx` | Modify | Badge `"Agente IA"` quando `order.orderSource === 'mcp_agent'` |
| `src/sections/account/account-online-store-form.tsx` | Modify | Bloco colapsável *"Descoberta por IA & Pedidos via Agentes (MCP)"* com switches e links copiáveis |
| `src/locales/langs/{pt,en,es}/common.json` | Modify | Chaves i18n para painel IA/MCP, checkout draft e selo Kanban |

---

### Task 1: Shared Online-Order Domain, Enriched `publicStoreIndex` & `firestore.rules`

**Files:**
- Create: `functions/online-orders-domain.js`
- Create: `functions/online-orders-domain.test.cjs`
- Modify: `functions/online-orders.js:1093-1187`
- Modify: `firestore.rules`

**Interfaces:**
- Consumes: `enterprises/{enterpriseId}`, `enterprises/{enterpriseId}/products`, `publicStoreIndex/{slug}`
- Produces:
  - `normalizeSearchText(value: string): string`
  - `sanitizeAiDiscoveryFlags(raw: object): { aiDiscoveryEnabled: boolean, mcpOrderingEnabled: boolean }`
  - `buildPublicStoreIndexSummary({ enterpriseId, slug, enterprise, onlineStore, products }): PublicStoreIndexDoc`
  - `buildStoreMenuJsonLd({ storeName, description, canonicalUrl, ogImage, logoUrl, whatsapp, address, openingHours, products, isOpen }): object`
  - Regras `allow read, write: if false;` em `firestore.rules` para `onlineOrderDrafts`, `mcpOtpChallenges`, `mcpCustomerSessions`, `mcpRateLimits`.

- [ ] **Step 1: Write the failing test in `functions/online-orders-domain.test.cjs`**

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test functions/online-orders-domain.test.cjs`
Expected: FAIL with `Cannot find module './online-orders-domain'`

- [ ] **Step 3: Implement `functions/online-orders-domain.js`**

```js
// ----------------------------------------------------------------------
// Shared Online-Order, Index Summary & Schema.org Domain Helpers
// ----------------------------------------------------------------------

const SCHEMA_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function roundMoney(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeAiDiscoveryFlags(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    aiDiscoveryEnabled: src.aiDiscoveryEnabled !== false,
    mcpOrderingEnabled: src.mcpOrderingEnabled !== false,
  };
}

function resolveDeliveryFeeFrom(onlineStore, enterprise) {
  const area = onlineStore?.deliveryArea;
  if (area && area.mode === 'radius' && Array.isArray(area.radiusTiers)) {
    const fees = area.radiusTiers
      .filter((t) => t && t.active !== false)
      .map((t) => Number(t.fee || 0))
      .filter((n) => Number.isFinite(n) && n >= 0);
    if (fees.length > 0) return roundMoney(Math.min(...fees));
  }
  if (area && area.mode === 'neighborhood' && Array.isArray(area.neighborhoods)) {
    const fees = area.neighborhoods
      .filter((n) => n && n.active !== false)
      .map((n) => Number(n.fee || 0))
      .filter((n) => Number.isFinite(n) && n >= 0);
    if (fees.length > 0) return roundMoney(Math.min(...fees));
  }
  return Math.max(0, roundMoney(onlineStore?.defaultDeliveryFee ?? enterprise?.defaultDeliveryFee ?? 0));
}

function buildPublicStoreIndexSummary({
  enterpriseId,
  slug,
  enterprise = {},
  onlineStore = {},
  products = [],
  updatedAt = new Date().toISOString(),
}) {
  const storeName = String(enterprise.tradeName || enterprise.name || slug).trim();
  const flags = sanitizeAiDiscoveryFlags(onlineStore);

  const visibleProducts = (Array.isArray(products) ? products : []).filter(
    (p) =>
      p &&
      p.active !== false &&
      p.showOnline === true &&
      (p.type === 'finished' || p.type !== 'raw' || Number(p.salePrice || 0) > 0)
  );

  const categories = Array.from(
    new Set(
      visibleProducts
        .map((p) => String(p.category || '').trim())
        .filter(Boolean)
    )
  ).slice(0, 12);

  const sortedForTop = [...visibleProducts].sort((a, b) => {
    const featDiff = Number(Boolean(b.featured)) - Number(Boolean(a.featured));
    if (featDiff !== 0) return featDiff;
    return String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
  });

  const topProducts = sortedForTop.slice(0, 10).map((p) => ({
    name: String(p.name || '').trim().slice(0, 100),
    price: roundMoney(Number(p.salePrice || 0)),
    ...(p.category ? { category: String(p.category).trim().slice(0, 60) } : {}),
  }));

  const city = enterprise.city ? String(enterprise.city).trim() : '';
  const state = enterprise.state ? String(enterprise.state).trim() : '';
  const neighborhood = enterprise.neighborhood ? String(enterprise.neighborhood).trim() : '';
  const description = onlineStore.description ? String(onlineStore.description).trim().slice(0, 260) : '';
  const logoUrl = onlineStore.logoUrl || enterprise.logoUrl || '';

  const summary = {
    enterpriseId: String(enterpriseId),
    slug: String(slug),
    enabled: onlineStore.enabled === true,
    aiDiscoveryEnabled: flags.aiDiscoveryEnabled,
    mcpOrderingEnabled: flags.mcpOrderingEnabled,
    storeName,
    storeNameNormalized: normalizeSearchText(storeName),
    categories,
    topProducts,
    acceptDelivery: onlineStore.acceptDelivery !== false,
    acceptPickup: onlineStore.acceptPickup !== false,
    minOrderAmount: Math.max(0, roundMoney(onlineStore.minOrderAmount || 0)),
    deliveryFeeFrom: resolveDeliveryFeeFrom(onlineStore, enterprise),
    updatedAt,
  };

  if (description) summary.description = description;
  if (city) {
    summary.city = city;
    summary.cityNormalized = normalizeSearchText(city);
  }
  if (state) summary.state = state;
  if (neighborhood) summary.neighborhood = neighborhood;
  if (logoUrl) summary.logoUrl = String(logoUrl);

  return summary;
}

function buildStoreMenuJsonLd({
  storeName,
  description,
  canonicalUrl,
  ogImage,
  logoUrl,
  whatsapp,
  address,
  openingHours = [],
  products = [],
  isOpen = true,
}) {
  const openingHoursSpecification = (Array.isArray(openingHours) ? openingHours : [])
    .filter((h) => h && !h.closed && h.open && h.close)
    .map((h) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: SCHEMA_DAYS[Number(h.day)] || 'Monday',
      opens: String(h.open),
      closes: String(h.close),
    }));

  const grouped = new Map();
  (Array.isArray(products) ? products : []).slice(0, 80).forEach((p) => {
    const sectionName = String(p.category || 'Cardápio').trim() || 'Cardápio';
    if (!grouped.has(sectionName)) grouped.set(sectionName, []);
    grouped.get(sectionName).push({
      '@type': 'MenuItem',
      name: String(p.name || ''),
      ...(p.description ? { description: String(p.description) } : {}),
      ...(p.imageUrl ? { image: String(p.imageUrl) } : {}),
      offers: {
        '@type': 'Offer',
        priceCurrency: 'BRL',
        price: Number(p.salePrice || 0).toFixed(2),
        availability: isOpen ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
      },
    });
  });

  const sections = Array.from(grouped.entries()).map(([name, hasMenuItem]) => ({
    '@type': 'MenuSection',
    name,
    hasMenuItem,
  }));

  const categories = Array.from(grouped.keys()).filter((c) => c !== 'Cardápio').slice(0, 6);
  const hasAddress = Boolean(address?.street || address?.city);

  return {
    '@context': 'https://schema.org',
    '@type': 'FoodEstablishment',
    name: storeName,
    description,
    url: canonicalUrl,
    ...(ogImage ? { image: ogImage } : {}),
    ...(logoUrl ? { logo: logoUrl } : {}),
    ...(whatsapp ? { telephone: String(whatsapp) } : {}),
    ...(categories.length > 0 ? { servesCuisine: categories } : {}),
    acceptsReservations: false,
    ...(hasAddress
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: [address.street, address.number].filter(Boolean).join(', '),
            addressLocality: address.city || '',
            addressRegion: address.state || '',
            postalCode: address.zipCode || '',
            addressCountry: 'BR',
          },
        }
      : {}),
    ...(openingHoursSpecification.length > 0 ? { openingHoursSpecification } : {}),
    hasMenu: {
      '@type': 'Menu',
      name: `Cardápio ${storeName}`,
      hasMenuSection: sections,
    },
    potentialAction: {
      '@type': 'OrderAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${canonicalUrl}?utm_source=search_action`,
        actionPlatform: [
          'http://schema.org/DesktopWebPlatform',
          'http://schema.org/MobileWebPlatform',
        ],
      },
    },
  };
}

module.exports = {
  SCHEMA_DAYS,
  roundMoney,
  normalizeSearchText,
  sanitizeAiDiscoveryFlags,
  resolveDeliveryFeeFrom,
  buildPublicStoreIndexSummary,
  buildStoreMenuJsonLd,
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test functions/online-orders-domain.test.cjs`
Expected: PASS (4/4 tests)

- [ ] **Step 5: Wire `buildPublicStoreIndexSummary` and `sanitizeAiDiscoveryFlags` in `functions/online-orders.js` + add server-only matches in `firestore.rules`**

Em `functions/online-orders.js`:
1. Importar `{ sanitizeAiDiscoveryFlags, buildPublicStoreIndexSummary, buildStoreMenuJsonLd }` de `./online-orders-domain`.
2. Em `upsertOnlineStoreConfig` (linhas ~1155-1185): incluir `...sanitizeAiDiscoveryFlags(onlineStore)` em `payload`, buscar `enterprises/${enterpriseId}/products` e gravar `buildPublicStoreIndexSummary({ enterpriseId, slug, enterprise: entSnap.data(), onlineStore: payload, products, updatedAt: nowIso() })` em `indexRef` (mantendo `{ merge: false }` no indexDoc para limpar campos antigos quando loja muda).
3. Em `publicStoreShareMeta`: substituir montagem manual do `jsonLd` por `buildStoreMenuJsonLd(...)` e adicionar `<link rel="alternate" type="text/markdown" href="${escapeHtmlAttr(canonicalUrl)}/llms.txt" title="Cardápio estruturado para IA" />`.
4. Em `placeOnlineOrder`: aceitar `draftId` opcional (`request.data?.draftId`) para marcar `onlineOrderDrafts/{draftId}` como `'confirmed'` após criar o pedido, e aceitar `orderSource === 'mcp_agent'` quando criado internamente pelo servidor MCP.

Em `firestore.rules`, adicionar os 4 blocos server-only antes do fechamento do `match /databases/{database}/documents`:

```text
    // === AI Discovery / MCP Server-Only Collections ===
    match /onlineOrderDrafts/{draftId} {
      allow read, write: if false;
    }
    match /mcpOtpChallenges/{challengeId} {
      allow read, write: if false;
    }
    match /mcpCustomerSessions/{tokenHash} {
      allow read, write: if false;
    }
    match /mcpRateLimits/{key} {
      allow read, write: if false;
    }
```

- [ ] **Step 6: Verify syntax & run tests, then commit**

Run: `node -c functions/online-orders.js && node --test functions/online-orders-domain.test.cjs`
Expected: PASS

```bash
git add functions/online-orders-domain.js functions/online-orders-domain.test.cjs functions/online-orders.js firestore.rules
git commit -m "feat(ai-discovery): enrich publicStoreIndex summary, Menu JSON-LD and server-only MCP rules"
```

---

### Task 2: AI Discovery Domain Renderers (`robots.txt`, `llms.txt`, `llms-full.txt`, Store `llms.md`, `sitemap.xml`, `server-card.json`)

**Files:**
- Create: `functions/ai-discovery/discovery-domain.js`
- Create: `functions/ai-discovery/discovery-domain.test.cjs`

**Interfaces:**
- Consumes: `PublicStoreIndexDoc[]`, storefront payload (`storeName`, `products`, `complementGroups`, `openingHours`, `loyalty`, `isOpen`, `deliveryArea`)
- Produces:
  - `renderRobotsTxt(baseUrl: string): string`
  - `renderPlatformLlmsTxt({ baseUrl, stores }): string`
  - `renderPlatformLlmsFullTxt({ baseUrl, stores }): string`
  - `renderStoreLlmsTxt({ baseUrl, slug, store }): string`
  - `renderSitemapXml({ baseUrl, stores }): string`
  - `buildMcpServerCard({ baseUrl }): object`

- [ ] **Step 1: Write the failing tests in `functions/ai-discovery/discovery-domain.test.cjs`**

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test functions/ai-discovery/discovery-domain.test.cjs`
Expected: FAIL with `Cannot find module './discovery-domain'`

- [ ] **Step 3: Implement `functions/ai-discovery/discovery-domain.js`**

```js
// ----------------------------------------------------------------------
// Pure Renderers for AI Discovery (llms.txt, llms-full.txt, sitemap, robots)
// ----------------------------------------------------------------------

const DAY_LABELS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const PAYMENT_LABELS_PT = {
  pix: 'PIX',
  cash: 'Dinheiro',
  credit_card: 'Cartão de Crédito',
  debit_card: 'Cartão de Débito',
};

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

function formatBrl(value) {
  const num = Number(value || 0);
  return `R$ ${num.toFixed(2).replace('.', ',')}`;
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function filterDiscoverableStores(stores) {
  return (Array.isArray(stores) ? stores : []).filter(
    (s) => s && s.enabled === true && s.aiDiscoveryEnabled !== false && s.slug
  );
}

function renderRobotsTxt(baseUrl) {
  const origin = stripTrailingSlash(baseUrl);
  const lines = [
    'User-agent: *',
    'Allow: /p/',
    'Allow: /s/',
    'Allow: /llms.txt',
    'Allow: /llms-full.txt',
    'Allow: /sitemap.xml',
    'Disallow: /dashboard/',
    'Disallow: /auth/',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: GPTBot',
    'Allow: /',
    '',
    'User-agent: Google-Extended',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    '',
    'User-agent: Applebot',
    'Allow: /',
  ];
  if (origin) {
    lines.push('', `Sitemap: ${origin}/sitemap.xml`);
  }
  return `${lines.join('\n')}\n`;
}

function renderPlatformLlmsTxt({ baseUrl, stores }) {
  const origin = stripTrailingSlash(baseUrl);
  const visible = filterDiscoverableStores(stores).sort((a, b) =>
    String(a.storeName || a.slug).localeCompare(String(b.storeName || b.slug), 'pt-BR')
  );

  const lines = [
    '# Cardápios Online & Pedidos via Agente IA',
    '',
    '> Diretório multi-tenant de lojas, cardápios estruturados em tempo real e pedidos assistidos por IA via Model Context Protocol (MCP).',
    '',
    '## Agentes IA & Servidor MCP',
    `- Endpoint MCP (Streamable HTTP JSON-RPC 2.0): POST ${origin}/mcp`,
    `- Descoberta MCP: ${origin}/.well-known/mcp/server-card.json`,
    `- Catálogo consolidado: ${origin}/llms-full.txt`,
    '- Fluxo recomendado: `search_stores` -> `get_store_menu` -> `quote_delivery` -> `create_order_draft` (link 1-clique) ou `request_customer_otp` + `verify_customer_otp` + `prepare_reorder_draft` / `confirm_order_from_draft`.',
    '',
    `## Lojas Disponíveis (${visible.length})`,
  ];

  if (visible.length === 0) {
    lines.push('- Nenhuma loja pública ativa no momento.');
  } else {
    visible.forEach((store) => {
      const location = [store.city, store.state].filter(Boolean).join(' - ');
      const modes = [
        store.acceptDelivery !== false ? 'Delivery' : '',
        store.acceptPickup !== false ? 'Retirada' : '',
      ].filter(Boolean);
      const cats = Array.isArray(store.categories) && store.categories.length > 0
        ? store.categories.slice(0, 6).join(', ')
        : '';
      const meta = [cats, modes.join(' e ')].filter(Boolean).join(' — ');
      const label = location ? `${store.storeName} (${location})` : store.storeName;
      lines.push(
        `- [${label}](${origin}/p/${store.slug}/llms.txt)${meta ? `: ${meta}` : ''}. Vitrine: ${origin}/p/${store.slug}`
      );
    });
  }

  return `${lines.join('\n')}\n`;
}

function renderPlatformLlmsFullTxt({ baseUrl, stores }) {
  const origin = stripTrailingSlash(baseUrl);
  const visible = filterDiscoverableStores(stores).slice(0, 100);
  const lines = [
    '# Catálogo Consolidado de Lojas (llms-full)',
    '',
    `> Endpoint MCP para pedidos em tempo real: POST ${origin}/mcp`,
    '',
  ];

  visible.forEach((store) => {
    const loc = [store.neighborhood, store.city, store.state].filter(Boolean).join(', ');
    lines.push(`## ${store.storeName} (\`${store.slug}\`)`);
    if (loc) lines.push(`- Localização: ${loc}`);
    if (store.description) lines.push(`- Descrição: ${store.description}`);
    lines.push(`- Cardápio Markdown completo: ${origin}/p/${store.slug}/llms.txt`);
    lines.push(`- Vitrine web: ${origin}/p/${store.slug}?utm_source=ai_agent&utm_medium=llms_full`);
    if (Array.isArray(store.topProducts) && store.topProducts.length > 0) {
      lines.push('- Principais itens:');
      store.topProducts.slice(0, 10).forEach((item) => {
        lines.push(`  - ${item.name} — ${formatBrl(item.price)}`);
      });
    }
    lines.push('');
  });

  return `${lines.join('\n')}\n`;
}

function renderStoreLlmsTxt({ baseUrl, slug, store }) {
  const origin = stripTrailingSlash(baseUrl);
  const storeUrl = `${origin}/p/${slug}`;
  const modes = [
    store.acceptDelivery !== false ? 'Delivery' : '',
    store.acceptPickup !== false ? 'Retirada no balcão' : '',
  ].filter(Boolean);

  const payments = Array.from(
    new Set([
      ...(store.acceptOnlinePix ? ['PIX Online'] : []),
      ...(Array.isArray(store.paymentMethodsOnDelivery)
        ? store.paymentMethodsOnDelivery.map((m) => PAYMENT_LABELS_PT[m] || m)
        : []),
    ])
  );

  const lines = [
    `# ${store.storeName}`,
    '',
    `> ${store.description || `Cardápio online oficial de ${store.storeName}.`}`,
    '',
    '## Informações da Loja',
    `- Slug MCP: \`${slug}\``,
    `- Status agora: ${store.isOpen ? 'Aberta agora' : `Fechada no momento (${store.closedReason || 'fora do horário'})`}`,
    `- Modalidades: ${modes.join(', ') || 'Consultar'}`,
    `- Tempo médio estimado: ${Number(store.estimatedMinutes || 40)} min`,
    `- Pedido mínimo: ${formatBrl(store.minOrderAmount || 0)}`,
    `- Taxa de entrega base: ${formatBrl(store.deliveryFee || 0)}`,
    `- Formas de pagamento: ${payments.join(', ') || 'Consultar'}`,
    `- Vitrine web: ${storeUrl}?utm_source=ai_agent&utm_medium=llms_txt`,
  ];

  if (store.address && (store.address.street || store.address.city)) {
    const addrLine = [
      [store.address.street, store.address.number].filter(Boolean).join(', '),
      store.address.neighborhood,
      [store.address.city, store.address.state].filter(Boolean).join(' - '),
    ]
      .filter(Boolean)
      .join(' · ');
    if (addrLine) lines.push(`- Endereço: ${addrLine}`);
  }

  if (Array.isArray(store.openingHours) && store.openingHours.length > 0) {
    const schedule = store.openingHours
      .map((h) =>
        h.closed
          ? `${DAY_LABELS_PT[Number(h.day)] || h.day}: fechado`
          : `${DAY_LABELS_PT[Number(h.day)] || h.day}: ${h.open}-${h.close}`
      )
      .join(' | ');
    lines.push(`- Horários: ${schedule}`);
  }

  if (store.loyalty?.enabled) {
    const reward = store.loyalty.rewardDescription || 'desconto ou brinde exclusivo';
    lines.push(`- Fidelidade: a cada ${store.loyalty.stampsGoal} pedidos elegíveis, ganhe ${reward}.`);
  }

  lines.push('', '## Cardápio');

  const products = Array.isArray(store.products) ? store.products : [];
  const groups = Array.isArray(store.complementGroups) ? store.complementGroups : [];
  const byCategory = new Map();
  products.forEach((p) => {
    const cat = String(p.category || 'Outros').trim() || 'Outros';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(p);
  });

  const orderedCats = [
    ...(Array.isArray(store.categoryOrder) ? store.categoryOrder : []).filter((c) => byCategory.has(c)),
    ...Array.from(byCategory.keys()).filter(
      (c) => !(Array.isArray(store.categoryOrder) && store.categoryOrder.includes(c))
    ),
  ];

  orderedCats.forEach((cat) => {
    lines.push('', `### ${cat}`);
    byCategory.get(cat).forEach((p) => {
      const priceText =
        p.promoActive && Number(p.originalPrice) > Number(p.salePrice)
          ? `de ${formatBrl(p.originalPrice)} por ${formatBrl(p.salePrice)}`
          : formatBrl(p.salePrice);
      lines.push(`- **${p.name}** (\`productId: ${p.id}\`) — ${priceText}`);
      if (p.description) lines.push(`  - ${p.description}`);
      if (p.servesCount) lines.push(`  - Serve ${p.servesCount} pessoa(s)`);

      const linked = groups.filter(
        (g) => Array.isArray(g.productIds) && g.productIds.includes(p.id) && Array.isArray(g.options) && g.options.length > 0
      );
      linked.forEach((g) => {
        const opts = g.options
          .map((o) =>
            Number(o.price || 0) > 0
              ? `${o.name} (+${formatBrl(o.price)})`
              : o.name
          )
          .join(', ');
        lines.push(`  - ${g.name} (min ${Number(g.minSelect || 0)}, máx ${Number(g.maxSelect || 1)}): ${opts}`);
      });
    });
  });

  lines.push(
    '',
    '## Como Pedir via Agente IA (MCP)',
    `- Endpoint MCP: POST ${origin}/mcp`,
    `- Novo pedido (link 1-clique): chame \`create_order_draft\` com \`slug: "${slug}"\` e os \`productId\` desejados.`,
    `- Repetir último pedido: chame \`request_customer_otp\` -> \`verify_customer_otp\` -> \`prepare_reorder_draft\` -> \`confirm_order_from_draft\` (ou entregue o \`checkoutUrl\` ao cliente).`,
    `- Link direto para o cliente: ${storeUrl}?utm_source=ai_agent&utm_medium=llms_txt`
  );

  return `${lines.join('\n')}\n`;
}

function renderSitemapXml({ baseUrl, stores }) {
  const origin = stripTrailingSlash(baseUrl);
  const visible = filterDiscoverableStores(stores);
  const entries = [];

  visible.forEach((store) => {
    const lastmod = store.updatedAt ? String(store.updatedAt).slice(0, 10) : new Date().toISOString().slice(0, 10);
    [
      { loc: `${origin}/p/${store.slug}`, priority: '1.0' },
      { loc: `${origin}/p/${store.slug}/llms.txt`, priority: '0.8' },
      { loc: `${origin}/s/${store.slug}`, priority: '0.7' },
    ].forEach((u) => {
      entries.push(
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
      );
    });
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

function buildMcpServerCard({ baseUrl }) {
  const origin = stripTrailingSlash(baseUrl);
  return {
    name: 'erp-minimals-storefront-mcp',
    version: '1.0.0',
    description: 'Servidor MCP remoto para descoberta de lojas/cardápios, recompra do último pedido e checkout 1-clique.',
    transport: 'streamable-http',
    endpoint: `${origin}/mcp`,
    llmsUrl: `${origin}/llms.txt`,
    authentication: {
      publicDiscovery: 'none',
      customerHistoryAndDirectOrder: 'whatsapp-otp-session',
    },
    tools: [
      'search_stores',
      'get_store_menu',
      'quote_delivery',
      'request_customer_otp',
      'verify_customer_otp',
      'get_customer_last_orders',
      'prepare_reorder_draft',
      'create_order_draft',
      'confirm_order_from_draft',
      'get_order_status',
    ],
  };
}

module.exports = {
  renderRobotsTxt,
  renderPlatformLlmsTxt,
  renderPlatformLlmsFullTxt,
  renderStoreLlmsTxt,
  renderSitemapXml,
  buildMcpServerCard,
};
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test functions/ai-discovery/discovery-domain.test.cjs`
Expected: PASS (6/6 tests)

- [ ] **Step 5: Commit**

```bash
git add functions/ai-discovery/discovery-domain.js functions/ai-discovery/discovery-domain.test.cjs
git commit -m "feat(ai-discovery): add pure llms.txt, llms-full, store llms.md, sitemap and MCP server card renderers"
```

---

### Task 3: AI Discovery Firestore Service & Static `public/robots.txt` Fallback

**Files:**
- Create: `functions/ai-discovery/discovery-service.js`
- Create: `public/robots.txt`

**Interfaces:**
- Consumes: `functions/ai-discovery/discovery-domain.js`, `functions/online-orders.js` (`loadStorefrontForSlugInternal`)
- Produces:
  - `resolvePublicBaseUrl(req): string`
  - `listDiscoverableStoreSummaries(): Promise<PublicStoreIndexDoc[]>`
  - `handleDiscoveryRoute(req, res, subPath): Promise<boolean>`

- [ ] **Step 1: Export `loadStorefrontForSlugInternal(slug)` from `functions/online-orders.js`**

Extrair o corpo de leitura de `getPublicStorefront` em uma função reutilizável `loadStorefrontForSlugInternal(slug)` (retornando `{ enterpriseId, slug, onlineStore, storefront }`) e chamá-la em `exports.getPublicStorefront` para evitar duplicação.

- [ ] **Step 2: Create `functions/ai-discovery/discovery-service.js`**

```js
const { getFirestore } = require('firebase-admin/firestore');
const { loadStorefrontForSlugInternal } = require('../online-orders');
const {
  renderRobotsTxt,
  renderPlatformLlmsTxt,
  renderPlatformLlmsFullTxt,
  renderStoreLlmsTxt,
  renderSitemapXml,
  buildMcpServerCard,
} = require('./discovery-domain');

function resolvePublicBaseUrl(req) {
  const configured = String(process.env.PUBLIC_STOREFRONT_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = String(req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req?.headers?.['x-forwarded-host'] || req?.hostname || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}

async function listDiscoverableStoreSummaries() {
  const db = getFirestore();
  const snap = await db.collection('publicStoreIndex').where('enabled', '==', true).get();
  return snap.docs
    .map((d) => ({ slug: d.id, ...d.data() }))
    .filter((s) => s.aiDiscoveryEnabled !== false);
}

function setDiscoveryHeaders(res, contentType, maxAge = 180, sMaxAge = 300) {
  res.set('Cache-Control', `public, max-age=${maxAge}, s-maxage=${sMaxAge}`);
  res.set('X-Content-Type-Options', 'nosniff');
  res.type(contentType);
}

async function handleDiscoveryRoute(req, res, subPath) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const baseUrl = resolvePublicBaseUrl(req);

  if (subPath === '/robots.txt') {
    setDiscoveryHeaders(res, 'text/plain; charset=utf-8', 600, 3600);
    res.status(200).send(renderRobotsTxt(baseUrl));
    return true;
  }

  if (subPath === '/llms.txt') {
    const stores = await listDiscoverableStoreSummaries();
    setDiscoveryHeaders(res, 'text/markdown; charset=utf-8');
    res.status(200).send(renderPlatformLlmsTxt({ baseUrl, stores }));
    return true;
  }

  if (subPath === '/llms-full.txt') {
    const stores = await listDiscoverableStoreSummaries();
    setDiscoveryHeaders(res, 'text/markdown; charset=utf-8');
    res.status(200).send(renderPlatformLlmsFullTxt({ baseUrl, stores }));
    return true;
  }

  if (subPath === '/sitemap.xml') {
    const stores = await listDiscoverableStoreSummaries();
    setDiscoveryHeaders(res, 'application/xml; charset=utf-8', 300, 600);
    res.status(200).send(renderSitemapXml({ baseUrl, stores }));
    return true;
  }

  if (subPath === '/mcp-server-card.json' || subPath === '/.well-known/mcp/server-card.json') {
    setDiscoveryHeaders(res, 'application/json; charset=utf-8', 300, 600);
    res.status(200).json(buildMcpServerCard({ baseUrl }));
    return true;
  }

  const storeMatch = subPath.match(/^\/stores\/([^/]+)\/llms\.(txt|md)$/i);
  if (storeMatch) {
    const slug = decodeURIComponent(storeMatch[1]).trim().toLowerCase();
    try {
      const { onlineStore, storefront } = await loadStorefrontForSlugInternal(slug);
      if (onlineStore?.aiDiscoveryEnabled === false) {
        res.status(404).type('text/plain; charset=utf-8').send('AI discovery disabled for this store');
        return true;
      }
      setDiscoveryHeaders(res, 'text/markdown; charset=utf-8', 120, 240);
      res.status(200).send(renderStoreLlmsTxt({ baseUrl, slug, store: storefront }));
      return true;
    } catch {
      res.status(404).type('text/plain; charset=utf-8').send('Store not found');
      return true;
    }
  }

  return false;
}

module.exports = {
  resolvePublicBaseUrl,
  listDiscoverableStoreSummaries,
  handleDiscoveryRoute,
};
```

- [ ] **Step 3: Create fallback `public/robots.txt`**

```txt
User-agent: *
Allow: /p/
Allow: /s/
Allow: /llms.txt
Allow: /llms-full.txt
Allow: /sitemap.xml
Disallow: /dashboard/
Disallow: /auth/

User-agent: OAI-SearchBot
Allow: /

User-agent: GPTBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /
```

- [ ] **Step 4: Verify syntax and commit**

Run: `node -c functions/ai-discovery/discovery-service.js && node -c functions/online-orders.js`
Expected: exit 0

```bash
git add functions/ai-discovery/discovery-service.js functions/online-orders.js public/robots.txt
git commit -m "feat(ai-discovery): add Firestore discovery HTTP service and static robots.txt fallback"
```

---

### Task 4: MCP Customer OTP Authentication & Scoped Session Engine

**Files:**
- Create: `functions/mcp/mcp-auth-otp.js`
- Create: `functions/mcp/mcp-auth-otp.test.cjs`
- Modify: `functions/whatsapp/whatsapp-service.js` (export helper `sendDirectWhatsappTextForEnterprise`)

**Interfaces:**
- Consumes: Evolution client inside `functions/whatsapp/whatsapp-service.js`, Firestore (`mcpOtpChallenges`, `mcpCustomerSessions`, `mcpRateLimits`)
- Produces:
  - `hashSecret(value: string, salt?: string): string`
  - `verifyHashedSecret(value: string, expectedHex: string, salt?: string): boolean`
  - `normalizeBrPhoneDigits(phone: string): string`
  - `requestCustomerOtp({ db, enterpriseId, slug, customerPhone, clientIp, sendWhatsappText }): Promise<{ challengeId, expiresInSeconds, channel }>`
  - `verifyCustomerOtp({ db, challengeId, code }): Promise<{ sessionToken, expiresInSeconds, phoneDigits, enterpriseId, slug }>`
  - `validateCustomerSession({ db, sessionToken, expectedEnterpriseId }): Promise<{ enterpriseId, slug, phoneDigits, customerName? }>`

- [ ] **Step 1: Write failing tests in `functions/mcp/mcp-auth-otp.test.cjs`**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  hashSecret,
  verifyHashedSecret,
  normalizeBrPhoneDigits,
  evaluateOtpVerification,
  evaluateRateLimitWindow,
} = require('./mcp-auth-otp');

test('hashSecret + verifyHashedSecret validates exact match in constant time', () => {
  const hash = hashSecret('482910', 'salt-1');
  assert.equal(verifyHashedSecret('482910', hash, 'salt-1'), true);
  assert.equal(verifyHashedSecret('482911', hash, 'salt-1'), false);
});

test('normalizeBrPhoneDigits strips country code 55 when 12-13 digits', () => {
  assert.equal(normalizeBrPhoneDigits('+55 (91) 98888-7777'), '91988887777');
  assert.equal(normalizeBrPhoneDigits('(91) 98888-7777'), '91988887777');
});

test('evaluateOtpVerification enforces expiry, used flag and max 5 attempts', () => {
  const now = 1_700_000_000_000;
  const salt = 's1';
  const codeHash = hashSecret('123456', salt);

  assert.equal(
    evaluateOtpVerification({ used: true, attempts: 0, expiresAtMs: now + 60_000, codeHash, salt }, '123456', now).errorCode,
    'otp_expired'
  );
  assert.equal(
    evaluateOtpVerification({ used: false, attempts: 5, expiresAtMs: now + 60_000, codeHash, salt }, '123456', now).errorCode,
    'otp_max_attempts'
  );
  assert.equal(
    evaluateOtpVerification({ used: false, attempts: 0, expiresAtMs: now - 1, codeHash, salt }, '123456', now).errorCode,
    'otp_expired'
  );
  assert.equal(
    evaluateOtpVerification({ used: false, attempts: 0, expiresAtMs: now + 60_000, codeHash, salt }, '000000', now).errorCode,
    'otp_invalid'
  );
  assert.equal(
    evaluateOtpVerification({ used: false, attempts: 0, expiresAtMs: now + 60_000, codeHash, salt }, '123456', now).ok,
    true
  );
});

test('evaluateRateLimitWindow blocks above maxCount within windowMs', () => {
  const now = 1_700_000_000_000;
  assert.equal(evaluateRateLimitWindow({ count: 3, windowStartedAtMs: now - 10_000 }, now, 15 * 60_000, 3).allowed, false);
  assert.equal(evaluateRateLimitWindow({ count: 3, windowStartedAtMs: now - 16 * 60_000 }, now, 15 * 60_000, 3).allowed, true);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test functions/mcp/mcp-auth-otp.test.cjs`
Expected: FAIL with `Cannot find module './mcp-auth-otp'`

- [ ] **Step 3: Implement `functions/mcp/mcp-auth-otp.js` and export `sendDirectWhatsappTextForEnterprise` in `functions/whatsapp/whatsapp-service.js`**

```js
const crypto = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');

const OTP_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 30 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_OTP_PER_PHONE = 3;
const MAX_OTP_PER_IP = 10;
const MAX_OTP_ATTEMPTS = 5;

function normalizeBrPhoneDigits(phone) {
  const raw = String(phone || '').replace(/\D/g, '');
  if (raw.startsWith('55') && (raw.length === 12 || raw.length === 13)) {
    return raw.slice(2);
  }
  return raw;
}

function hashSecret(value, salt = '') {
  return crypto.createHash('sha256').update(`${salt}:${String(value || '')}`).digest('hex');
}

function verifyHashedSecret(value, expectedHex, salt = '') {
  const actual = Buffer.from(hashSecret(value, salt), 'hex');
  const expected = Buffer.from(String(expectedHex || ''), 'hex');
  if (actual.length !== expected.length || actual.length === 0) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function evaluateRateLimitWindow(existing, nowMs, windowMs, maxCount) {
  if (!existing || nowMs - Number(existing.windowStartedAtMs || 0) >= windowMs) {
    return { allowed: true, nextCount: 1, nextWindowStartMs: nowMs };
  }
  const count = Number(existing.count || 0);
  if (count >= maxCount) {
    return { allowed: false, nextCount: count, nextWindowStartMs: Number(existing.windowStartedAtMs) };
  }
  return { allowed: true, nextCount: count + 1, nextWindowStartMs: Number(existing.windowStartedAtMs) };
}

function evaluateOtpVerification(challenge, inputCode, nowMs = Date.now()) {
  if (!challenge || challenge.used === true) {
    return { ok: false, errorCode: 'otp_expired' };
  }
  if (Number(challenge.attempts || 0) >= MAX_OTP_ATTEMPTS) {
    return { ok: false, errorCode: 'otp_max_attempts' };
  }
  if (Number(challenge.expiresAtMs || 0) < nowMs) {
    return { ok: false, errorCode: 'otp_expired' };
  }
  const cleanCode = String(inputCode || '').replace(/\D/g, '');
  if (!verifyHashedSecret(cleanCode, challenge.codeHash, challenge.salt)) {
    return { ok: false, errorCode: 'otp_invalid' };
  }
  return { ok: true };
}

async function consumeRateLimit(db, key, maxCount, nowMs) {
  const ref = db.doc(`mcpRateLimits/${key}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : null;
    const verdict = evaluateRateLimitWindow(data, nowMs, RATE_WINDOW_MS, maxCount);
    if (!verdict.allowed) return false;
    tx.set(ref, {
      count: verdict.nextCount,
      windowStartedAtMs: verdict.nextWindowStartMs,
      expiresAt: Timestamp.fromMillis(verdict.nextWindowStartMs + RATE_WINDOW_MS),
    });
    return true;
  });
}

async function requestCustomerOtp({ db, enterpriseId, slug, storeName, customerPhone, clientIp, sendWhatsappText }) {
  const phoneDigits = normalizeBrPhoneDigits(customerPhone);
  if (phoneDigits.length < 10 || phoneDigits.length > 11) {
    return { ok: false, errorCode: 'invalid_phone', message: 'Informe um celular brasileiro com DDD (10 ou 11 dígitos).' };
  }

  const nowMs = Date.now();
  const phoneKey = `otp_phone_${hashSecret(`${enterpriseId}:${phoneDigits}`).slice(0, 24)}`;
  const ipKey = `otp_ip_${hashSecret(clientIp || 'unknown').slice(0, 24)}`;

  const [phoneOk, ipOk] = await Promise.all([
    consumeRateLimit(db, phoneKey, MAX_OTP_PER_PHONE, nowMs),
    consumeRateLimit(db, ipKey, MAX_OTP_PER_IP, nowMs),
  ]);
  if (!phoneOk || !ipOk) {
    return {
      ok: false,
      errorCode: 'otp_rate_limited',
      message: 'Muitas solicitações de código em sequência. Aguarde 15 minutos ou finalize pelo link do cardápio.',
    };
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const codeHash = hashSecret(code, salt);

  const sendResult = await sendWhatsappText({
    enterpriseId,
    phoneDigits,
    text: `Seu código de confirmação em *${storeName}* é: *${code}*\n\nVálido por 5 minutos. Não compartilhe se você não solicitou este pedido via assistente IA.`,
  });

  if (!sendResult?.ok) {
    return {
      ok: false,
      errorCode: 'whatsapp_not_configured',
      message: 'Esta loja não possui envio automático por WhatsApp ativo. Monte o carrinho com create_order_draft e envie o link de checkout 1-clique ao cliente.',
    };
  }

  const ref = db.collection('mcpOtpChallenges').doc();
  await ref.set({
    enterpriseId,
    slug,
    phoneDigits,
    codeHash,
    salt,
    attempts: 0,
    used: false,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: Timestamp.fromMillis(nowMs + OTP_TTL_MS),
  });

  return {
    ok: true,
    challengeId: ref.id,
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    channel: 'whatsapp',
  };
}

async function verifyCustomerOtp({ db, challengeId, code }) {
  const cleanId = String(challengeId || '').trim();
  if (!cleanId) return { ok: false, errorCode: 'otp_invalid', message: 'challengeId obrigatório.' };

  const ref = db.doc(`mcpOtpChallenges/${cleanId}`);
  const nowMs = Date.now();

  const txResult = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { ok: false, errorCode: 'otp_expired' };
    const data = snap.data() || {};
    const expiresAtMs = data.expiresAt?.toMillis ? data.expiresAt.toMillis() : 0;
    const verdict = evaluateOtpVerification({ ...data, expiresAtMs }, code, nowMs);
    if (!verdict.ok) {
      if (verdict.errorCode === 'otp_invalid') {
        tx.update(ref, { attempts: Number(data.attempts || 0) + 1 });
      }
      return verdict;
    }
    tx.update(ref, { used: true, verifiedAt: new Date(nowMs).toISOString() });
    return { ok: true, enterpriseId: data.enterpriseId, slug: data.slug, phoneDigits: data.phoneDigits };
  });

  if (!txResult.ok) {
    return { ok: false, errorCode: txResult.errorCode, message: 'Código inválido ou expirado.' };
  }

  const sessionToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashSecret(sessionToken);
  await db.doc(`mcpCustomerSessions/${tokenHash}`).set({
    enterpriseId: txResult.enterpriseId,
    slug: txResult.slug,
    phoneDigits: txResult.phoneDigits,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: Timestamp.fromMillis(nowMs + SESSION_TTL_MS),
  });

  return {
    ok: true,
    sessionToken,
    expiresInSeconds: Math.round(SESSION_TTL_MS / 1000),
    enterpriseId: txResult.enterpriseId,
    slug: txResult.slug,
    phoneDigits: txResult.phoneDigits,
  };
}

async function validateCustomerSession({ db, sessionToken, expectedEnterpriseId }) {
  const raw = String(sessionToken || '').trim();
  if (!raw) return null;
  const tokenHash = hashSecret(raw);
  const snap = await db.doc(`mcpCustomerSessions/${tokenHash}`).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  const expiresAtMs = data.expiresAt?.toMillis ? data.expiresAt.toMillis() : 0;
  if (expiresAtMs <= Date.now()) return null;
  if (expectedEnterpriseId && data.enterpriseId !== expectedEnterpriseId) return null;
  return {
    enterpriseId: String(data.enterpriseId),
    slug: String(data.slug),
    phoneDigits: String(data.phoneDigits),
  };
}

module.exports = {
  hashSecret,
  verifyHashedSecret,
  normalizeBrPhoneDigits,
  evaluateOtpVerification,
  evaluateRateLimitWindow,
  requestCustomerOtp,
  verifyCustomerOtp,
  validateCustomerSession,
};
```

Em `functions/whatsapp/whatsapp-service.js`: exportar `sendDirectWhatsappTextForEnterprise({ enterpriseId, phoneDigits, text })` reaproveitando `loadEnterpriseWhatsappConfig` + `evolutionClient.sendText` já existentes (retornando `{ ok: false }` graciosamente se não houver instância ativa).

- [ ] **Step 4: Run tests and verify**

Run: `node --test functions/mcp/mcp-auth-otp.test.cjs && node -c functions/whatsapp/whatsapp-service.js`
Expected: PASS (4/4 tests)

- [ ] **Step 5: Commit**

```bash
git add functions/mcp/mcp-auth-otp.js functions/mcp/mcp-auth-otp.test.cjs functions/whatsapp/whatsapp-service.js
git commit -m "feat(mcp): add WhatsApp OTP authentication, rate limiting and scoped customer sessions"
```

---

### Task 5: Order Drafts, Live Reorder Revalidation & Idempotent Confirmation

**Files:**
- Create: `functions/mcp/order-drafts.js`
- Create: `functions/mcp/order-drafts.test.cjs`

**Interfaces:**
- Consumes: `functions/online-orders.js` (catálogo efetivo, cotação de entrega, criação de pedido `placeOnlineOrderInternal`)
- Produces:
  - `revalidateReorderItems({ lastOrderItems, catalogProducts, complementGroups }): { items, warnings }`
  - `createOrderDraft({ db, baseUrl, slug, input, session }): Promise<DraftResponse>`
  - `prepareReorderDraft({ db, baseUrl, slug, session, orderId? }): Promise<DraftResponse>`
  - `confirmOrderFromDraft({ db, baseUrl, draftId, session, paymentMethod?, notes? }): Promise<ConfirmResponse>`
  - `handlers.getOnlineOrderDraft(request)` (para `erpActions`)

- [ ] **Step 1: Write failing tests in `functions/mcp/order-drafts.test.cjs`**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const { revalidateReorderItems, assertDraftConfirmable } = require('./order-drafts');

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

test('assertDraftConfirmable enforces tenant scope, phone match, expiry and idempotency', () => {
  const now = 1_700_000_000_000;
  const session = { enterpriseId: 'ent-1', phoneDigits: '91988887777' };

  assert.equal(
    assertDraftConfirmable(
      { enterpriseId: 'ent-1', status: 'confirmed', confirmedOrderId: 'ord-9', expiresAtMs: now + 60_000 },
      session,
      now
    ).errorCode,
    'draft_already_confirmed'
  );
  assert.equal(
    assertDraftConfirmable(
      { enterpriseId: 'ent-2', status: 'pending', expiresAtMs: now + 60_000 },
      session,
      now
    ).errorCode,
    'draft_not_found'
  );
  assert.equal(
    assertDraftConfirmable(
      { enterpriseId: 'ent-1', sessionPhoneDigits: '91999990000', status: 'pending', expiresAtMs: now + 60_000 },
      session,
      now
    ).errorCode,
    'session_invalid_or_expired'
  );
  assert.equal(
    assertDraftConfirmable(
      { enterpriseId: 'ent-1', status: 'pending', expiresAtMs: now - 10 },
      session,
      now
    ).errorCode,
    'draft_expired'
  );
  assert.equal(
    assertDraftConfirmable(
      { enterpriseId: 'ent-1', status: 'pending', expiresAtMs: now + 60_000 },
      session,
      now
    ).ok,
    true
  );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test functions/mcp/order-drafts.test.cjs`
Expected: FAIL with `Cannot find module './order-drafts'`

- [ ] **Step 3: Implement `functions/mcp/order-drafts.js`**

Implementar:
- `revalidateReorderItems({ lastOrderItems, catalogProducts, complementGroups })`: compara preço atual do produto + complementos ativos; adiciona aviso textual em `warnings[]` quando um produto/complemento saiu do cardápio ou teve alteração de preço.
- `assertDraftConfirmable(draft, session, nowMs)`: valida `enterpriseId`, `sessionPhoneDigits` (se definido no draft), `expiresAtMs` e status `'confirmed'` (retornando `{ ok: false, errorCode: 'draft_already_confirmed', confirmedOrderId, confirmedOrderCode }`).
- `createOrderDraft`, `prepareReorderDraft`, `confirmOrderFromDraft` (usando `db.runTransaction` para transição atômica `'pending' → 'confirmed'` antes de gravar o pedido em `enterprises/{id}/onlineOrders` com `orderSource: 'mcp_agent'` e `utm: { source: 'ai_agent', medium: 'mcp' }`).
- `handlers.getOnlineOrderDraft(request)` para o router `erpActions` (recebe `{ slug, draftId }`, valida expiração e `status === 'pending'`, retorna itens + `warnings` + campos de entrega/cliente pré-preenchidos).

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test functions/mcp/order-drafts.test.cjs`
Expected: PASS (2/2 tests)

- [ ] **Step 5: Commit**

```bash
git add functions/mcp/order-drafts.js functions/mcp/order-drafts.test.cjs functions/online-orders.js
git commit -m "feat(mcp): add order drafts, live reorder revalidation and idempotent transaction confirmation"
```

---

### Task 6: MCP Streamable HTTP Protocol, 10 Tools & Consolidated `aiGatewayHttp`

**Files:**
- Create: `functions/mcp/mcp-protocol.js`
- Create: `functions/mcp/mcp-protocol.test.cjs`
- Create: `functions/mcp/mcp-tools.js`
- Create: `functions/ai-gateway.js`
- Modify: `functions/index.js`

**Interfaces:**
- Consumes: `functions/ai-discovery/discovery-service.js`, `functions/mcp/mcp-auth-otp.js`, `functions/mcp/order-drafts.js`
- Produces:
  - `dispatchMcpJsonRpc(payload, registry): Promise<{ statusCode, body }>`
  - `exports.aiGatewayHttp` em `functions/index.js`
  - `orderDrafts.handlers` registrado em `ERP_ACTION_HANDLERS` em `functions/index.js`

- [ ] **Step 1: Write failing tests in `functions/mcp/mcp-protocol.test.cjs`**

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const { dispatchMcpJsonRpc } = require('./mcp-protocol');

const MOCK_REGISTRY = {
  tools: [
    {
      name: 'search_stores',
      description: 'Busca lojas ativas',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
      handler: async ({ query }) => ({ stores: [{ slug: 'super-acai', query }] }),
    },
  ],
  resources: [
    { uri: 'stores://directory', name: 'Diretório de Lojas', mimeType: 'text/markdown' },
  ],
  readResource: async (uri) => ({ uri, mimeType: 'text/markdown', text: '# Lojas' }),
};

test('initialize returns protocolVersion 2025-03-26 and capabilities', async () => {
  const res = await dispatchMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, MOCK_REGISTRY);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.result.protocolVersion, '2025-03-26');
  assert.ok(res.body.result.capabilities.tools);
});

test('tools/list and tools/call dispatch cleanly', async () => {
  const list = await dispatchMcpJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, MOCK_REGISTRY);
  assert.equal(list.body.result.tools[0].name, 'search_stores');

  const call = await dispatchMcpJsonRpc(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_stores', arguments: { query: 'acai' } } },
    MOCK_REGISTRY
  );
  assert.equal(call.body.result.structuredContent.stores[0].slug, 'super-acai');
});

test('unknown method returns JSON-RPC -32601', async () => {
  const res = await dispatchMcpJsonRpc({ jsonrpc: '2.0', id: 4, method: 'foo/bar' }, MOCK_REGISTRY);
  assert.equal(res.body.error.code, -32601);
});

test('notifications/initialized returns 202 without body', async () => {
  const res = await dispatchMcpJsonRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, MOCK_REGISTRY);
  assert.equal(res.statusCode, 202);
  assert.equal(res.body, null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test functions/mcp/mcp-protocol.test.cjs`
Expected: FAIL with `Cannot find module './mcp-protocol'`

- [ ] **Step 3: Implement `functions/mcp/mcp-protocol.js`, `functions/mcp/mcp-tools.js`, `functions/ai-gateway.js` and wire `functions/index.js`**

- `mcp-protocol.js`: stateless JSON-RPC 2.0 router tratando `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read` e erros padronizados (`-32600`, `-32601`, `-32602`, `-32603`).
- `mcp-tools.js`: implementa todas as 10 tools especificadas na Seção 6.2 da spec (`search_stores`, `get_store_menu`, `quote_delivery`, `request_customer_otp`, `verify_customer_otp`, `get_customer_last_orders`, `prepare_reorder_draft`, `create_order_draft`, `confirm_order_from_draft`, `get_order_status`) + resources `stores://directory` e `store://{slug}/llms.txt`.
- `ai-gateway.js`: exporta `aiGatewayHttp = onRequest({ maxInstances: 2, memory: '256MiB', concurrency: 80, cors: true }, ...)` despachando `POST /mcp` para `dispatchMcpJsonRpc` e `GET /*` para `handleDiscoveryRoute`.
- `functions/index.js`: adicionar `exports.aiGatewayHttp = aiGateway.aiGatewayHttp;` e `...orderDrafts.handlers` dentro de `ERP_ACTION_HANDLERS`.

- [ ] **Step 4: Run all backend tests and syntax checks**

Run: `node -c functions/index.js && node --test functions/online-orders-domain.test.cjs functions/ai-discovery/*.test.cjs functions/mcp/*.test.cjs`
Expected: PASS (all tests green)

- [ ] **Step 5: Commit**

```bash
git add functions/mcp/mcp-protocol.js functions/mcp/mcp-protocol.test.cjs functions/mcp/mcp-tools.js functions/ai-gateway.js functions/index.js
git commit -m "feat(mcp): add stateless Streamable HTTP MCP server, 10 tools and consolidated aiGatewayHttp"
```

---

### Task 7: Frontend SEO (`Menu` + `OrderAction` + `Product` JSON-LD) & WebMCP Hook

**Files:**
- Modify: `src/sections/public-store/public-store-seo-head.tsx`
- Create: `src/sections/public-store/use-storefront-webmcp.ts`
- Modify: `src/sections/public-store/view/public-product-detail-view.tsx`
- Modify: `src/sections/public-store/view/public-storefront-view.tsx`
- Create: `src/sections/public-store/__tests__/public-store-seo.test.ts`
- Create: `src/sections/public-store/__tests__/use-storefront-webmcp.test.ts`

**Interfaces:**
- Consumes: `PublicStorefront`, `PublicStorefrontProduct`, `PublicCartContext`
- Produces:
  - `buildStoreJsonLd(store, slug, origin)` e `buildProductJsonLd(store, product, slug, productSlug, origin)`
  - `PublicProductSeoHead` component
  - `useStorefrontWebMcp({ store, slug, onAddProduct, onOpenCheckout })`

- [ ] **Step 1: Write failing Vitest tests in `public-store-seo.test.ts` and `use-storefront-webmcp.test.ts`**

```ts
// src/sections/public-store/__tests__/public-store-seo.test.ts
import { describe, it, expect } from 'vitest';
import { buildStoreJsonLd, buildProductJsonLd } from '../public-store-seo-head';

describe('public store JSON-LD builders', () => {
  const store = {
    storeName: 'Super Açaí',
    isOpen: true,
    acceptDelivery: true,
    acceptPickup: true,
    products: [
      { id: 'p1', name: 'Açaí 500ml', category: 'Açaí', salePrice: 22, description: 'Puro' },
    ],
  } as any;

  it('builds FoodEstablishment with hasMenu and OrderAction', () => {
    const ld = buildStoreJsonLd(store, 'super-acai', 'https://loja.exemplo.com');
    expect(ld['@type']).toBe('FoodEstablishment');
    expect(ld.hasMenu['@type']).toBe('Menu');
    expect(ld.potentialAction['@type']).toBe('OrderAction');
    expect(ld.potentialAction.target.urlTemplate).toContain('utm_source=search_action');
  });

  it('builds Product JSON-LD with BRL Offer', () => {
    const ld = buildProductJsonLd(store, store.products[0], 'super-acai', 'acai-500ml', 'https://loja.exemplo.com');
    expect(ld['@type']).toBe('Product');
    expect(ld.offers.priceCurrency).toBe('BRL');
    expect(ld.offers.price).toBe('22.00');
  });
});
```

- [ ] **Step 2: Run Vitest to verify it fails**

Run: `yarn vitest run src/sections/public-store/__tests__/public-store-seo.test.ts`
Expected: FAIL (`buildStoreJsonLd is not exported`)

- [ ] **Step 3: Implement SEO enhancements & `useStorefrontWebMcp` + wire into views**

- Em `public-store-seo-head.tsx`: exportar `buildStoreJsonLd` (com `hasMenu`, `servesCuisine`, `OrderAction`), `buildProductJsonLd`, adicionar `<link rel="alternate" type="text/markdown" href={`${canonicalUrl}/llms.txt`} title="Cardápio estruturado para IA" />` e exportar `PublicProductSeoHead`.
- Em `public-product-detail-view.tsx`: renderizar `<PublicProductSeoHead store={store} product={product} slug={slug} productSlug={productSlug} />`.
- Em `use-storefront-webmcp.ts`: hook tipado que registra `list_menu_items`, `add_to_cart` e `open_checkout` quando `navigator.modelContext?.registerTool` existir (e faz `unregisterTool` no cleanup; no-op silencioso nos demais navegadores).
- Em `public-storefront-view.tsx`: chamar `useStorefrontWebMcp` e adicionar `data-ai-action="search-menu"` / `data-ai-action="open-checkout"` nos controles principais (respeitando `public-store-ux-perf.mdc`).

- [ ] **Step 4: Run ESLint, TSC & Vitest, then commit**

Run:
```bash
./node_modules/.bin/eslint --fix src/sections/public-store/public-store-seo-head.tsx src/sections/public-store/use-storefront-webmcp.ts src/sections/public-store/view/public-product-detail-view.tsx src/sections/public-store/view/public-storefront-view.tsx src/sections/public-store/__tests__/public-store-seo.test.ts src/sections/public-store/__tests__/use-storefront-webmcp.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/public-store/public-store-seo-head.tsx src/sections/public-store/use-storefront-webmcp.ts src/sections/public-store/view/public-product-detail-view.tsx src/sections/public-store/view/public-storefront-view.tsx src/sections/public-store/__tests__/public-store-seo.test.ts src/sections/public-store/__tests__/use-storefront-webmcp.test.ts
./node_modules/.bin/tsc --noEmit
yarn vitest run src/sections/public-store/__tests__
```
Expected: 0 errors, 0 warnings, all tests PASS.

```bash
git add src/sections/public-store/public-store-seo-head.tsx src/sections/public-store/use-storefront-webmcp.ts src/sections/public-store/view/public-product-detail-view.tsx src/sections/public-store/view/public-storefront-view.tsx src/sections/public-store/__tests__/public-store-seo.test.ts src/sections/public-store/__tests__/use-storefront-webmcp.test.ts
git commit -m "feat(public-store): add Menu/Product JSON-LD, llms.txt alternate link and WebMCP hook"
```

---

### Task 8: 1-Click Draft Checkout Hydration (`?draft=`) & Kanban `"Agente IA"` Badge

**Files:**
- Modify: `src/api/firestore/online-orders.ts`
- Create: `src/sections/public-store/public-order-draft.ts`
- Create: `src/sections/public-store/__tests__/public-order-draft.test.ts`
- Modify: `src/sections/public-store/view/public-checkout-view.tsx`
- Modify: `src/sections/pos/online-order-kanban/online-order-kanban-card.tsx`

**Interfaces:**
- Consumes: `erpActions` (`action: 'getOnlineOrderDraft'`), `PublicCartContext.replaceLines`
- Produces:
  - `OnlineOrderSource` incluindo `'mcp_agent'`
  - `getOnlineOrderDraftCf(slug: string, draftId: string): Promise<OnlineOrderDraftPayload | null>`
  - `mapDraftToCartLines(draft: OnlineOrderDraftPayload, catalog: PublicStorefrontProduct[]): PublicCartLine[]`

- [ ] **Step 1: Write failing test in `src/sections/public-store/__tests__/public-order-draft.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { mapDraftToCartLines } from '../public-order-draft';

describe('mapDraftToCartLines', () => {
  it('hydrates cart lines preserving complements, notes and catalog imageUrl', () => {
    const lines = mapDraftToCartLines(
      {
        draftId: 'd-1',
        slug: 'super-acai',
        deliveryType: 'delivery',
        items: [
          {
            productId: 'p1',
            name: 'Açaí 500ml',
            qty: 2,
            unitPrice: 25,
            lineTotal: 50,
            notes: 'Sem banana',
            complements: [
              { groupId: 'g1', groupName: 'Adicionais', optionId: 'o1', optionName: 'Granola', qty: 1, unitPrice: 3 },
            ],
          },
        ],
        warnings: ['Preço atualizado'],
        subtotal: 50,
        deliveryFee: 6,
        total: 56,
      },
      [{ id: 'p1', name: 'Açaí 500ml', salePrice: 22, imageUrl: 'https://img/p1.webp' }]
    );

    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(2);
    expect(lines[0].imageUrl).toBe('https://img/p1.webp');
    expect(lines[0].complements?.[0].optionName).toBe('Granola');
    expect(lines[0].notes).toBe('Sem banana');
  });
});
```

- [ ] **Step 2: Run Vitest to verify it fails**

Run: `yarn vitest run src/sections/public-store/__tests__/public-order-draft.test.ts`
Expected: FAIL (`Cannot find module '../public-order-draft'`)

- [ ] **Step 3: Implement types, callable, `public-order-draft.ts`, checkout hydration & Kanban badge**

- Em `src/api/firestore/online-orders.ts`: incluir `'mcp_agent'` em `OnlineOrderSource`, adicionar `OnlineOrderDraftPayload`, `getOnlineOrderDraftCf` (chamando `erpActions` com `action: 'getOnlineOrderDraft'`) e aceitar `draftId?: string` em `placeOnlineOrderCf`.
- Em `public-order-draft.ts`: implementar `mapDraftToCartLines`.
- Em `public-checkout-view.tsx`: ler `draft` de `useSearchParams()`, exibir `<CheckoutSkeleton />` enquanto hidrata o rascunho, chamar `cart.replaceLines(mappedLines)`, pré-preencher nome/telefone/modalidade/endereço/pagamento/observações, exibir `<Alert severity="info">` (*"Pedido pré-montado pelo Assistente IA — revise antes de confirmar"*) + eventuais `warnings[]`, e enviar `draftId` ao confirmar o pedido.
- Em `online-order-kanban-card.tsx`: renderizar `<Label variant="soft" color="info" startIcon={<Iconify icon="solar:magic-stick-3-bold-duotone" width={14} />}>Agente IA</Label>` quando `order.orderSource === 'mcp_agent'`.

- [ ] **Step 4: Run ESLint, TSC & Vitest, then commit**

Run:
```bash
./node_modules/.bin/eslint --fix src/api/firestore/online-orders.ts src/sections/public-store/public-order-draft.ts src/sections/public-store/__tests__/public-order-draft.test.ts src/sections/public-store/view/public-checkout-view.tsx src/sections/pos/online-order-kanban/online-order-kanban-card.tsx
./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/online-orders.ts src/sections/public-store/public-order-draft.ts src/sections/public-store/__tests__/public-order-draft.test.ts src/sections/public-store/view/public-checkout-view.tsx src/sections/pos/online-order-kanban/online-order-kanban-card.tsx
./node_modules/.bin/tsc --noEmit
yarn vitest run src/sections/public-store/__tests__
```
Expected: 0 errors, 0 warnings, all tests PASS.

```bash
git add src/api/firestore/online-orders.ts src/sections/public-store/public-order-draft.ts src/sections/public-store/__tests__/public-order-draft.test.ts src/sections/public-store/view/public-checkout-view.tsx src/sections/pos/online-order-kanban/online-order-kanban-card.tsx
git commit -m "feat(public-store): hydrate 1-click AI order drafts at checkout and add AI Agent badge to Kanban"
```

---

### Task 9: Store Settings Card (AI Discovery / MCP Toggles), i18n (`pt`/`en`/`es`) & Full Gate

**Files:**
- Modify: `src/api/firestore/platform.ts`
- Modify: `src/sections/account/account-online-store-form.tsx`
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Consumes: `upsertOnlineStoreConfigCf`
- Produces: campos `aiDiscoveryEnabled` (default `true`) e `mcpOrderingEnabled` (default `true`) em `OnlineStoreConfig` + card colapsável na tela da loja com links copiáveis (`/p/:slug/llms.txt` e `/mcp`) e botão de preview.

- [ ] **Step 1: Update `OnlineStoreConfig` and `mapOnlineStore` in `src/api/firestore/platform.ts`**

Adicionar:
- `aiDiscoveryEnabled?: boolean;`
- `mcpOrderingEnabled?: boolean;`
Em `mapOnlineStore`:
- `aiDiscoveryEnabled: data.aiDiscoveryEnabled !== false,`
- `mcpOrderingEnabled: data.mcpOrderingEnabled !== false,`

- [ ] **Step 2: Add i18n keys to `pt`, `en` and `es` `common.json`**

Adicionar bloco `onlineStore.aiDiscovery` nos 3 arquivos com título, subtítulo, labels dos switches `aiDiscoveryEnabled` / `mcpOrderingEnabled`, botões *"Copiar URL"*, *"Abrir preview Markdown"* e textos do banner de rascunho no checkout + badge `"Agente IA"`.

- [ ] **Step 3: Add collapsible Card *"Descoberta por IA & Pedidos via Agentes (MCP)"* in `account-online-store-form.tsx`**

- Adicionar `aiDiscoveryEnabled: zod.boolean().default(true)` e `mcpOrderingEnabled: zod.boolean().default(true)` no schema Zod e defaultValues.
- Incluir os dois campos no payload enviado para `upsertOnlineStoreConfigCf`.
- Renderizar `Card` + `CardHeader` colapsável (`Iconify` up/down) + `Collapse` + `Divider` + `Stack` com os 2 `Field.Switch` e campos somente leitura com botão copiar (`navigator.clipboard.writeText` + `toast.success`) para `${origin}/p/${slug}/llms.txt` e `${origin}/mcp`, mais botão *"Abrir cardápio IA"* (`window.open(..., '_blank', 'noopener')`).

- [ ] **Step 4: Run complete verification gate across the entire repo**

Run:
```bash
./node_modules/.bin/eslint --fix src/api/firestore/platform.ts src/sections/account/account-online-store-form.tsx
./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/platform.ts src/sections/account/account-online-store-form.tsx
./node_modules/.bin/tsc --noEmit
yarn vitest run
node --test functions/online-orders-domain.test.cjs functions/ai-discovery/*.test.cjs functions/mcp/*.test.cjs
yarn check:amplify --skip-build
```
Expected: 0 errors, 0 warnings, all Vitest + Node tests PASS, Amplify check green.

- [ ] **Step 5: Commit**

```bash
git add src/api/firestore/platform.ts src/sections/account/account-online-store-form.tsx src/locales/langs/pt/common.json src/locales/langs/en/common.json src/locales/langs/es/common.json
git commit -m "feat(account): add AI discovery & MCP ordering settings card and i18n (pt/en/es)"
```
