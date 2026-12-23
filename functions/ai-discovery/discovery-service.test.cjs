const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

// ----------------------------------------------------------------------
// Minimal in-memory Firestore, installed before the service is loaded
// ----------------------------------------------------------------------

let store = new Map();

function docRef(docPath) {
  return {
    get: async () => {
      const data = store.get(docPath);
      return { id: docPath.split('/').pop(), exists: data !== undefined, data: () => data };
    },
  };
}

function queryRef(collectionPath, filters = []) {
  return {
    where: (field, _op, value) => queryRef(collectionPath, [...filters, [field, value]]),
    limit: () => queryRef(collectionPath, filters),
    get: async () => {
      const depth = collectionPath.split('/').length + 1;
      const docs = [...store.entries()]
        .filter(([key]) => key.startsWith(`${collectionPath}/`) && key.split('/').length === depth)
        .filter(([, data]) => filters.every(([field, value]) => data[field] === value))
        .map(([key, data]) => ({ id: key.split('/').pop(), exists: true, data: () => data }));
      return { docs, empty: docs.length === 0 };
    },
  };
}

const firestorePath = require.resolve('firebase-admin/firestore');
require.cache[firestorePath] = {
  id: firestorePath,
  filename: firestorePath,
  loaded: true,
  exports: {
    getFirestore: () => ({ settings: () => {}, doc: docRef, collection: (p) => queryRef(p) }),
    FieldValue: { increment: (n) => n, serverTimestamp: () => 'ts', delete: () => undefined },
  },
};

const onlineOrders = require('../online-orders');
const { renderRobotsTxt } = require('./discovery-domain');
const {
  resolvePublicBaseUrl,
  listDiscoverableStoreSummaries,
  handleDiscoveryRoute,
} = require('./discovery-service');

// ----------------------------------------------------------------------

const BASE_URL = 'https://loja.exemplo.com';
const ERROR_404_CACHE = 'public, max-age=60, s-maxage=60';

function assertDiscoveryErrorHeaders(res, { statusCode, cacheControl }) {
  assert.equal(res.statusCode, statusCode);
  assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(res.headers['Cache-Control'], cacheControl);
}

function seed() {
  store = new Map([
    ['plans/pro', { code: 'pro', entitlements: ['online_orders'] }],
    [
      'publicStoreIndex/super-acai',
      { enterpriseId: 'ent-1', enabled: true, aiDiscoveryEnabled: true, storeName: 'Super Açaí' },
    ],
    [
      'publicStoreIndex/loja-privada',
      { enterpriseId: 'ent-2', enabled: true, aiDiscoveryEnabled: false, storeName: 'Loja Privada' },
    ],
    [
      'publicStoreIndex/loja-inativa',
      { enterpriseId: 'ent-3', enabled: false, storeName: 'Loja Inativa' },
    ],
    [
      'enterprises/ent-1',
      {
        tradeName: 'Super Açaí',
        subscription: { planId: 'pro' },
        onlineStore: { enabled: true, slug: 'super-acai' },
      },
    ],
    [
      'enterprises/ent-2',
      {
        tradeName: 'Loja Privada',
        subscription: { planId: 'pro' },
        onlineStore: { enabled: true, slug: 'loja-privada', aiDiscoveryEnabled: false },
      },
    ],
    [
      'enterprises/ent-3',
      {
        tradeName: 'Loja Inativa',
        subscription: { planId: 'pro' },
        onlineStore: { enabled: false, slug: 'loja-inativa' },
      },
    ],
    [
      'enterprises/ent-1/products/p1',
      { name: 'Açaí 500ml', category: 'Açaí', salePrice: 22, active: true, showOnline: true },
    ],
  ]);
}

function makeRes() {
  const res = { statusCode: undefined, headers: {}, contentType: undefined, body: undefined };
  res.set = (name, value) => {
    res.headers[name] = value;
    return res;
  };
  res.type = (value) => {
    res.contentType = value;
    return res;
  };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.send = (body) => {
    res.body = body;
    return res;
  };
  res.json = res.send;
  return res;
}

async function call(subPath, method = 'GET') {
  const res = makeRes();
  const req = { method, headers: { 'x-forwarded-host': 'loja.exemplo.com' } };
  const handled = await handleDiscoveryRoute(req, res, subPath);
  return { handled, res };
}

test.beforeEach(() => {
  delete process.env.PUBLIC_STOREFRONT_BASE_URL;
  seed();
});

test('resolvePublicBaseUrl prefers the configured URL without trailing slashes', () => {
  process.env.PUBLIC_STOREFRONT_BASE_URL = ' https://cardapio.exemplo.com// ';
  assert.equal(
    resolvePublicBaseUrl({ headers: { 'x-forwarded-host': 'outra.com' } }),
    'https://cardapio.exemplo.com'
  );
});

test('resolvePublicBaseUrl uses the first forwarded proto and host', () => {
  const headers = { 'x-forwarded-proto': 'http, https', 'x-forwarded-host': 'a.com, b.com' };
  assert.equal(resolvePublicBaseUrl({ headers, hostname: 'c.com' }), 'http://a.com');
});

test('resolvePublicBaseUrl falls back to hostname over https, then to empty', () => {
  assert.equal(resolvePublicBaseUrl({ headers: {}, hostname: 'c.com' }), 'https://c.com');
  assert.equal(resolvePublicBaseUrl({ headers: {} }), '');
  assert.equal(resolvePublicBaseUrl(undefined), '');
});

test('listDiscoverableStoreSummaries excludes disabled and opted-out stores', async () => {
  const stores = await listDiscoverableStoreSummaries();
  assert.deepEqual(
    stores.map((s) => s.slug),
    ['super-acai']
  );
});

test('/robots.txt is served as cacheable plain text', async () => {
  const { handled, res } = await call('/robots.txt');
  assert.equal(handled, true);
  assert.equal(res.statusCode, 200);
  assert.equal(res.contentType, 'text/plain; charset=utf-8');
  assert.equal(res.headers['Cache-Control'], 'public, max-age=600, s-maxage=3600');
  assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(res.body, renderRobotsTxt(BASE_URL));
});

for (const subPath of ['/llms.txt', '/llms-full.txt', '/sitemap.xml']) {
  test(`${subPath} lists only discoverable stores`, async () => {
    const { handled, res } = await call(subPath);
    assert.equal(handled, true);
    assert.equal(res.statusCode, 200);
    assert.equal(
      res.contentType,
      subPath === '/sitemap.xml' ? 'application/xml; charset=utf-8' : 'text/markdown; charset=utf-8'
    );
    assert.match(res.body, /https:\/\/loja\.exemplo\.com\/p\/super-acai/);
    assert.doesNotMatch(res.body, /loja-privada|loja-inativa/);
  });
}

for (const subPath of ['/mcp-server-card.json', '/.well-known/mcp/server-card.json']) {
  test(`${subPath} returns the MCP server card`, async () => {
    const { handled, res } = await call(subPath);
    assert.equal(handled, true);
    assert.equal(res.statusCode, 200);
    assert.equal(res.contentType, 'application/json; charset=utf-8');
    assert.equal(res.body.endpoint, `${BASE_URL}/mcp`);
  });
}

for (const ext of ['txt', 'md']) {
  test(`/stores/:slug/llms.${ext} renders the live menu`, async () => {
    const { handled, res } = await call(`/stores/super-acai/llms.${ext}`);
    assert.equal(handled, true);
    assert.equal(res.statusCode, 200);
    assert.equal(res.contentType, 'text/markdown; charset=utf-8');
    assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(res.headers['Cache-Control'], 'public, max-age=120, s-maxage=240');
    assert.match(res.body, /# Super Açaí/);
    assert.match(res.body, /productId: p1/);
  });

  test(`/stores/:slug/llms.${ext} returns 404 when aiDiscoveryEnabled is false`, async () => {
    const { handled, res } = await call(`/stores/loja-privada/llms.${ext}`);
    assert.equal(handled, true);
    assert.equal(res.body, 'AI discovery disabled for this store');
    assertDiscoveryErrorHeaders(res, { statusCode: 404, cacheControl: ERROR_404_CACHE });
  });

  test(`/stores/:slug/llms.${ext} returns 404 when online store is disabled`, async () => {
    const { handled, res } = await call(`/stores/loja-inativa/llms.${ext}`);
    assert.equal(handled, true);
    assert.equal(res.body, 'Store not found');
    assertDiscoveryErrorHeaders(res, { statusCode: 404, cacheControl: ERROR_404_CACHE });
  });
}

test('store route renders links with the canonical slug', async () => {
  const { res } = await call(`/stores/${encodeURIComponent('Super Açaí')}/llms.txt`);
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /Slug MCP: `super-acai`/);
});

test('unknown and malformed store slugs return 404', async () => {
  for (const slug of ['nao-existe', '%E0%A4%A']) {
    const { handled, res } = await call(`/stores/${slug}/llms.txt`);
    assert.equal(handled, true);
    assert.equal(res.body, 'Store not found');
    assertDiscoveryErrorHeaders(res, { statusCode: 404, cacheControl: ERROR_404_CACHE });
  }
});

test('store route returns 503 on unexpected Firestore failure', async () => {
  const originalLoad = onlineOrders.loadStorefrontForSlugInternal;
  onlineOrders.loadStorefrontForSlugInternal = async () => {
    const err = new Error('firestore outage');
    err.code = 'internal';
    throw err;
  };

  try {
    const { handled, res } = await call('/stores/super-acai/llms.txt');
    assert.equal(handled, true);
    assert.equal(res.body, 'Service temporarily unavailable');
    assertDiscoveryErrorHeaders(res, { statusCode: 503, cacheControl: 'no-store' });
  } finally {
    onlineOrders.loadStorefrontForSlugInternal = originalLoad;
  }
});

test('unknown paths and non-read methods are left to the caller', async () => {
  for (const [subPath, method] of [
    ['/mcp', 'GET'],
    ['/robots.txt', 'POST'],
  ]) {
    const { handled, res } = await call(subPath, method);
    assert.equal(handled, false);
    assert.equal(res.statusCode, undefined);
  }
  assert.equal((await call('/robots.txt', 'HEAD')).handled, true);
});

test('getPublicStorefront returns the storefront from the shared loader', async () => {
  const loaded = await onlineOrders.loadStorefrontForSlugInternal('super-acai');
  assert.equal(loaded.enterpriseId, 'ent-1');
  assert.equal(loaded.slug, 'super-acai');
  assert.equal(loaded.onlineStore.enabled, true);
  const storefront = await onlineOrders.getPublicStorefront.run({ data: { slug: 'super-acai' } });
  assert.deepEqual(storefront, loaded.storefront);
  assert.equal(storefront.products[0].id, 'p1');
});

test('static public/robots.txt matches the dynamic rules', () => {
  const file = fs.readFileSync(path.join(__dirname, '../../public/robots.txt'), 'utf8');
  assert.equal(file.trim(), renderRobotsTxt('').trim());
});
