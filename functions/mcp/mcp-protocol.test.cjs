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
    {
      name: 'strict_tool',
      description: 'Valida argumentos',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['slug'],
        properties: {
          slug: { type: 'string' },
          mode: { type: 'string', enum: ['a', 'b'] },
          limit: { type: 'integer', minimum: 1, maximum: 20 },
          items: {
            type: 'array',
            maxItems: 1,
            items: {
              type: 'object',
              required: ['id'],
              properties: { id: { type: 'string' } },
            },
          },
        },
      },
      handler: async (args) => ({ args }),
    },
    {
      name: 'business_error',
      description: 'Erro semântico',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => ({ errorCode: 'store_closed', message: 'm', suggestedAction: 's' }),
    },
    {
      name: 'boom',
      description: 'Falha inesperada',
      inputSchema: { type: 'object', properties: {} },
      handler: async () => {
        throw new Error('secret db detail');
      },
    },
  ],
  resources: [
    { uri: 'stores://directory', name: 'Diretório de Lojas', mimeType: 'text/markdown' },
  ],
  resourceTemplates: [{ uriTemplate: 'store://{slug}/llms.txt', name: 'Cardápio' }],
  readResource: async (uri) =>
    uri === 'store://missing/llms.txt' ? null : { uri, mimeType: 'text/markdown', text: '# Lojas' },
};

const send = (method, params, id = 1) =>
  dispatchMcpJsonRpc({ jsonrpc: '2.0', id, method, params }, MOCK_REGISTRY);
const callTool = (name, args) => send('tools/call', { name, arguments: args });

async function withSilencedErrors(run) {
  const original = console.error;
  console.error = () => {};
  try {
    return await run();
  } finally {
    console.error = original;
  }
}

test('initialize returns protocolVersion 2025-03-26 and capabilities', async () => {
  const res = await send('initialize', {});
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.result.protocolVersion, '2025-03-26');
  assert.ok(res.body.result.capabilities.tools);
  assert.ok(res.body.result.capabilities.resources);
  assert.equal(res.body.result.serverInfo.name, 'erp-minimals-storefront-mcp');
});

test('ping returns an empty result and echoes the id', async () => {
  const res = await send('ping', undefined, 'abc');
  assert.deepEqual(res.body, { jsonrpc: '2.0', id: 'abc', result: {} });
});

test('tools/list and tools/call dispatch cleanly', async () => {
  const list = await send('tools/list');
  assert.equal(list.body.result.tools[0].name, 'search_stores');
  assert.equal(list.body.result.tools[0].handler, undefined);

  const call = await callTool('search_stores', { query: 'acai' });
  const { structuredContent, content, isError } = call.body.result;
  assert.equal(structuredContent.stores[0].slug, 'super-acai');
  assert.deepEqual(JSON.parse(content[0].text), structuredContent);
  assert.equal(isError, false);
});

test('results carrying an errorCode are flagged with isError', async () => {
  const res = await callTool('business_error', {});
  assert.equal(res.body.result.isError, true);
  assert.equal(res.body.result.structuredContent.errorCode, 'store_closed');
});

test('invalid tool arguments return -32602 naming the offending field', async () => {
  for (const [args, field] of [
    [{}, 'slug'],
    [undefined, 'slug'],
    [{ slug: 1 }, 'slug'],
    [{ slug: 'x', mode: 'c' }, 'mode'],
    [{ slug: 'x', limit: 21 }, 'limit'],
    [{ slug: 'x', limit: 1.5 }, 'limit'],
    [{ slug: 'x', extra: true }, 'extra'],
    [{ slug: 'x', items: [{}] }, 'items[0].id'],
    [{ slug: 'x', items: [{ id: '1' }, { id: '2' }] }, 'items'],
  ]) {
    const res = await callTool('strict_tool', args);
    assert.equal(res.body.error?.code, -32602, JSON.stringify(args));
    assert.ok(res.body.error.message.includes(field), res.body.error.message);
  }
  assert.equal((await callTool('strict_tool', [])).body.error.code, -32602);
  const nullOptional = await callTool('strict_tool', { slug: 'x', limit: null });
  assert.equal(nullOptional.body.result.isError, false);
});

test('unknown tool returns -32602', async () => {
  assert.equal((await callTool('nope', {})).body.error.code, -32602);
  assert.equal((await send('tools/call')).body.error.code, -32602);
});

test('unexpected handler failure returns -32603 without leaking details', async () => {
  const res = await withSilencedErrors(() => callTool('boom', {}));
  assert.equal(res.body.error.code, -32603);
  assert.equal(res.body.id, 1);
  assert.doesNotMatch(JSON.stringify(res.body), /secret|stack|at /);
});

test('resources list, templates and read', async () => {
  const list = await send('resources/list');
  assert.equal(list.body.result.resources[0].uri, 'stores://directory');
  const templates = await send('resources/templates/list');
  assert.equal(templates.body.result.resourceTemplates[0].uriTemplate, 'store://{slug}/llms.txt');
  const read = await send('resources/read', { uri: 'stores://directory' });
  assert.equal(read.body.result.contents[0].text, '# Lojas');
  assert.equal((await send('resources/read', {})).body.error.code, -32602);
  const missing = await send('resources/read', { uri: 'store://missing/llms.txt' });
  assert.equal(missing.body.error.code, -32002);
});

test('unknown method returns JSON-RPC -32601', async () => {
  const res = await send('foo/bar', undefined, 4);
  assert.equal(res.body.error.code, -32601);
  assert.equal(res.body.id, 4);
});

test('notifications/initialized returns 202 without body', async () => {
  const res = await dispatchMcpJsonRpc(
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    MOCK_REGISTRY
  );
  assert.equal(res.statusCode, 202);
  assert.equal(res.body, null);
});

test('malformed requests return 400 with -32600', async () => {
  for (const payload of [
    null,
    undefined,
    'x',
    [],
    {},
    { jsonrpc: '1.0', id: 1, method: 'ping' },
    { jsonrpc: '2.0', id: 1 },
    { jsonrpc: '2.0', id: {}, method: 'ping' },
    { jsonrpc: '2.0', id: null, method: 'ping' },
    Array.from({ length: 21 }, (_, id) => ({ jsonrpc: '2.0', id, method: 'ping' })),
  ]) {
    const res = await dispatchMcpJsonRpc(payload, MOCK_REGISTRY);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error.code, -32600);
  }
});

test('batches answer only the requests that carry an id', async () => {
  const res = await dispatchMcpJsonRpc(
    [
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'foo' },
    ],
    MOCK_REGISTRY
  );
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.map((r) => r.id), [1, 2]);

  const onlyNotifications = await dispatchMcpJsonRpc(
    [{ jsonrpc: '2.0', method: 'notifications/initialized' }],
    MOCK_REGISTRY
  );
  assert.deepEqual(onlyNotifications, { statusCode: 202, body: null });
});
