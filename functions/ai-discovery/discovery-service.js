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
  const configured = String(process.env.PUBLIC_STOREFRONT_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (configured) return configured;
  const proto = String(req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req?.headers?.['x-forwarded-host'] || req?.hostname || '')
    .split(',')[0]
    .trim();
  return host ? `${proto}://${host}` : '';
}

async function listDiscoverableStoreSummaries() {
  const snap = await getFirestore()
    .collection('publicStoreIndex')
    .where('enabled', '==', true)
    .get();
  return snap.docs
    .map((d) => ({ ...d.data(), slug: d.id }))
    .filter((s) => s.aiDiscoveryEnabled !== false);
}

function setDiscoveryHeaders(res, contentType, maxAge = 180, sMaxAge = 300) {
  res.set('Cache-Control', `public, max-age=${maxAge}, s-maxage=${sMaxAge}`);
  res.set('X-Content-Type-Options', 'nosniff');
  res.type(contentType);
}

// Retorna `true` quando a rota foi respondida; `false` deixa a resposta para o chamador.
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
    try {
      // decodeURIComponent lança URIError em slug malformado: também vira 404.
      const { slug, onlineStore, storefront } = await loadStorefrontForSlugInternal(
        decodeURIComponent(storeMatch[1])
      );
      if (onlineStore.aiDiscoveryEnabled === false) {
        res.status(404).type('text/plain; charset=utf-8').send('AI discovery disabled for this store');
        return true;
      }
      const body = renderStoreLlmsTxt({ baseUrl, slug, store: storefront });
      setDiscoveryHeaders(res, 'text/markdown; charset=utf-8', 120, 240);
      res.status(200).send(body);
      return true;
    } catch (err) {
      if (!(err instanceof URIError) && err?.code !== 'not-found' && err?.code !== 'invalid-argument') {
        console.error('store llms.txt failed:', err?.message || err);
      }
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
