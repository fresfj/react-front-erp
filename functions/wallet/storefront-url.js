// ----------------------------------------------------------------------
// Public storefront origin for customer-facing wallet links.
// Cloud Functions request hosts must never be baked into Google Wallet cards.
// ----------------------------------------------------------------------

const DEFAULT_PUBLIC_STOREFRONT_ORIGIN = 'https://app.ds3i.com.br';

function stripTrailingSlash(value) {
  return String(value || '')
    .trim()
    .replace(/\/+$/, '');
}

function isBackendHost(baseUrl) {
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase();
    return (
      hostname.endsWith('.cloudfunctions.net') ||
      hostname.endsWith('.run.app') ||
      hostname.endsWith('.a.run.app')
    );
  } catch {
    return true;
  }
}

function originFromRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req?.headers?.['x-forwarded-host'] || req?.hostname || '')
    .split(',')[0]
    .trim();
  return host ? `${proto}://${host}` : '';
}

function resolveStorefrontBaseUrl(req) {
  const configured = stripTrailingSlash(process.env.PUBLIC_STOREFRONT_BASE_URL);
  if (configured && !isBackendHost(configured)) {
    return configured;
  }

  const resolved = stripTrailingSlash(originFromRequest(req));
  if (resolved && !isBackendHost(resolved)) {
    return resolved;
  }

  return DEFAULT_PUBLIC_STOREFRONT_ORIGIN;
}

module.exports = {
  DEFAULT_PUBLIC_STOREFRONT_ORIGIN,
  isBackendHost,
  resolveStorefrontBaseUrl,
};
