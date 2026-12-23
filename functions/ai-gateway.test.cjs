const test = require('node:test');
const assert = require('node:assert/strict');

// Firestore is never reached here: discovery is stubbed and the MCP calls used are static.
const firestorePath = require.resolve('firebase-admin/firestore');
const { Timestamp, FieldValue } = require(firestorePath);
const settingsCalls = [];
require.cache[firestorePath].exports = {
  Timestamp,
  FieldValue,
  getFirestore: () => ({ settings: (value) => settingsCalls.push(value) }),
};

const discovery = require('./ai-discovery/discovery-service');
const {
  aiGatewayHttp,
  handleAiGatewayRequest,
  normalizeGatewayPath,
  resolveClientIp,
} = require('./ai-gateway');

// ----------------------------------------------------------------------

function createRes() {
  const res = {
    headers: {},
    headersSent: false,
    set(name, value) {
      res.headers[name] = value;
      return res;
    },
    type(value) {
      res.contentType = value;
      return res;
    },
    status(code) {
      res.statusCode = code;
      return res;
    },
    send(body) {
      res.body = body;
      res.headersSent = true;
      return res;
    },
    json(body) {
      return res.send(body);
    },
    end() {
      return res.send(undefined);
    },
  };
  return res;
}

async function request(method, path, body) {
  const res = createRes();
  await handleAiGatewayRequest({ method, path, body, headers: {}, hostname: 'x.com' }, res);
  return res;
}

async function withDiscovery(stub, run) {
  const original = discovery.handleDiscoveryRoute;
  const originalError = console.error;
  discovery.handleDiscoveryRoute = stub;
  console.error = () => {};
  try {
    return await run();
  } finally {
    discovery.handleDiscoveryRoute = original;
    console.error = originalError;
  }
}

const PING = { jsonrpc: '2.0', id: 1, method: 'ping' };

// ----------------------------------------------------------------------

test('normalizeGatewayPath handles prefixes, slashes and storefront aliases', () => {
  for (const [input, expected] of [
    ['/mcp', '/mcp'],
    ['/mcp/', '/mcp'],
    ['/aiGatewayHttp/mcp', '/mcp'],
    ['//aiGatewayHttp//mcp', '/mcp'],
    ['/aiGatewayHttp', '/'],
    ['/aiGatewayHttpFoo', '/aiGatewayHttpFoo'],
    ['/aiGatewayHttp/llms.txt', '/llms.txt'],
    ['/stores/super-acai/llms.txt', '/stores/super-acai/llms.txt'],
    ['/p/super-acai/llms.md', '/stores/super-acai/llms.md'],
    ['', '/'],
    [undefined, '/'],
  ]) {
    assert.equal(normalizeGatewayPath(input), expected);
  }
});

test('resolveClientIp uses the hop appended by Google, not the spoofable first entry', () => {
  const headers = { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' };
  assert.equal(resolveClientIp({ headers }), '2.2.2.2');
  assert.equal(resolveClientIp({ headers: {}, ip: '3.3.3.3' }), '3.3.3.3');
  assert.equal(resolveClientIp({ headers: {} }), 'unknown');
});

test('POST /mcp dispatches JSON-RPC and is never cached', async () => {
  for (const path of ['/mcp', '/aiGatewayHttp/mcp']) {
    const res = await request('POST', path, PING);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { jsonrpc: '2.0', id: 1, result: {} });
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
  }
});

test('POST /mcp accepts a raw JSON string and rejects unparseable text with -32700', async () => {
  assert.deepEqual((await request('POST', '/mcp', JSON.stringify(PING))).body.result, {});
  const res = await request('POST', '/mcp', '{oops');
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error.code, -32700);
});

test('notifications answer 202 with an empty body', async () => {
  const res = await request('POST', '/mcp', {
    jsonrpc: '2.0',
    method: 'notifications/initialized',
  });
  assert.equal(res.statusCode, 202);
  assert.equal(res.body, undefined);
});

test('tools/list exposes the same 10 tools as the public server card', async () => {
  const { buildMcpServerCard } = require('./ai-discovery/discovery-domain');
  const res = await request('POST', '/mcp', { ...PING, method: 'tools/list' });
  const names = res.body.result.tools.map((tool) => tool.name);
  assert.equal(names.length, 10);
  assert.deepEqual(names, buildMcpServerCard({ baseUrl: '' }).tools);
});

test('GET and DELETE /mcp return 405 because there is no SSE stream or session', async () => {
  for (const method of ['GET', 'DELETE']) {
    const res = await request(method, '/mcp');
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers.Allow, 'POST, OPTIONS');
  }
});

test('GET and HEAD are routed to discovery with the normalized path', async () => {
  const seen = [];
  const stub = async (_req, res, subPath) => {
    seen.push(subPath);
    res.status(200).send('ok');
    return true;
  };
  await withDiscovery(stub, async () => {
    assert.equal((await request('GET', '/aiGatewayHttp/llms.txt')).body, 'ok');
    assert.equal((await request('HEAD', '/stores/a/llms.txt')).statusCode, 200);
  });
  assert.deepEqual(seen, ['/llms.txt', '/stores/a/llms.txt']);
});

test('unexpected discovery failure returns an uncached 503 without details', async () => {
  const stub = async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=180');
    throw new Error('secret detail');
  };
  const res = await withDiscovery(stub, () => request('GET', '/llms.txt'));
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
  assert.doesNotMatch(res.body, /secret/);
});

test('unknown routes return 404', async () => {
  assert.equal((await request('GET', '/nope')).statusCode, 404);
  assert.equal((await request('POST', '/llms.txt', PING)).statusCode, 404);
});

test('Firestore is configured before first use, as online-orders expects', async () => {
  await request('POST', '/mcp', PING);
  assert.deepEqual(settingsCalls[0], { ignoreUndefinedProperties: true });
});

test('aiGatewayHttp keeps the low-cost runtime options', () => {
  const endpoint = aiGatewayHttp.__endpoint;
  assert.equal(endpoint.maxInstances, 2);
  assert.equal(endpoint.availableMemoryMb, 256);
  assert.equal(endpoint.concurrency, 80);
  assert.equal(endpoint.timeoutSeconds, 60);
});
