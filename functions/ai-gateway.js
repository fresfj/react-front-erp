const { onRequest } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');

const { createMcpRegistry } = require('./mcp/mcp-tools');
const discovery = require('./ai-discovery/discovery-service');
const { RPC_ERRORS, rpcErrorBody, dispatchMcpJsonRpc } = require('./mcp/mcp-protocol');

// ----------------------------------------------------------------------
// Single public HTTP entrypoint: AI discovery (GET) + MCP server (POST /mcp)
// ----------------------------------------------------------------------

let _firestore;

/**
 * Settings are only accepted before the first Firestore operation, and online-orders.js
 * relies on them to write orders, so they must be applied before any read made here.
 */
function db() {
  if (!_firestore) {
    _firestore = getFirestore();
    try {
      _firestore.settings({ ignoreUndefinedProperties: true });
    } catch {
      // already initialized
    }
  }
  return _firestore;
}

function normalizeGatewayPath(rawPath) {
  const path = `/${String(rawPath || '')}`
    .replace(/\/{2,}/g, '/')
    .replace(/^\/aiGatewayHttp(?=\/|$)/, '')
    .replace(/\/$/, '')
    .replace(/^\/p\/([^/]+)\/(llms\.(?:txt|md))$/i, '/stores/$1/$2');
  return path || '/';
}

/** Google appends the real peer as the last hop; earlier entries can be forged by the caller. */
function resolveClientIp(req) {
  const hops = String(req.headers?.['x-forwarded-for'] || '')
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-1) || req.ip || 'unknown';
}

function sendText(res, statusCode, body) {
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.status(statusCode).type('text/plain; charset=utf-8').send(body);
}

async function resolveMcpResponse(req) {
  let payload = req.body;
  // Clients that omit `Content-Type: application/json` have the body delivered as text.
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return { statusCode: 400, body: rpcErrorBody(null, RPC_ERRORS.PARSE_ERROR, 'JSON inválido.') };
    }
  }
  try {
    const registry = createMcpRegistry({
      db: db(),
      baseUrl: discovery.resolvePublicBaseUrl(req),
      clientIp: resolveClientIp(req),
    });
    return await dispatchMcpJsonRpc(payload, registry);
  } catch (err) {
    console.error('aiGatewayHttp mcp failed:', err?.message || err);
    return {
      statusCode: 500,
      body: rpcErrorBody(null, RPC_ERRORS.INTERNAL_ERROR, 'Erro interno. Tente novamente.'),
    };
  }
}

async function handleMcp(req, res) {
  if (req.method !== 'POST') {
    res.set('Allow', 'POST, OPTIONS');
    sendText(res, 405, 'Method not allowed');
    return;
  }
  const { statusCode, body } = await resolveMcpResponse(req);
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.status(statusCode);
  if (body === null) res.end();
  else res.json(body);
}

async function handleDiscovery(req, res, path) {
  try {
    db();
    const handled = await discovery.handleDiscoveryRoute(req, res, path);
    if (!handled) sendText(res, 404, 'Not found');
  } catch (err) {
    console.error('aiGatewayHttp discovery failed:', path, err?.message || err);
    if (!res.headersSent) sendText(res, 503, 'Service temporarily unavailable');
  }
}

async function handleAiGatewayRequest(req, res) {
  const path = normalizeGatewayPath(req.path);
  if (path === '/mcp') {
    await handleMcp(req, res);
  } else if (req.method === 'GET' || req.method === 'HEAD') {
    await handleDiscovery(req, res, path);
  } else {
    sendText(res, 404, 'Not found');
  }
}

const aiGatewayHttp = onRequest(
  { maxInstances: 2, memory: '256MiB', concurrency: 80, timeoutSeconds: 60, cors: true },
  handleAiGatewayRequest
);

module.exports = {
  aiGatewayHttp,
  resolveClientIp,
  normalizeGatewayPath,
  handleAiGatewayRequest,
};
