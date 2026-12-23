// ----------------------------------------------------------------------
// Stateless JSON-RPC 2.0 router for the MCP Streamable HTTP transport
// ----------------------------------------------------------------------

const PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = { name: 'erp-minimals-storefront-mcp', version: '1.0.0' };
const MAX_BATCH_SIZE = 20;

const RPC_ERRORS = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  RESOURCE_NOT_FOUND: -32002,
};

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function rpcErrorBody(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// ----------------------------------------------------------------------
// Validation of the JSON Schema subset used by the tool definitions
// ----------------------------------------------------------------------

const TYPE_CHECKS = {
  object: isPlainObject,
  array: Array.isArray,
  string: (value) => typeof value === 'string',
  number: (value) => Number.isFinite(value),
  integer: (value) => Number.isInteger(value),
  boolean: (value) => typeof value === 'boolean',
};

function validateObject(schema, value, path) {
  const properties = schema.properties || {};
  const pathOf = (key) => (path ? `${path}.${key}` : key);

  const missing = (schema.required || []).find((key) => value[key] === undefined || value[key] === null);
  if (missing) return `"${pathOf(missing)}" é obrigatório`;

  for (const [key, child] of Object.entries(value)) {
    if (!Object.hasOwn(properties, key)) {
      if (schema.additionalProperties === false) return `"${pathOf(key)}" não é reconhecido`;
    } else if (child !== undefined && child !== null) {
      // Agents often send null for optional fields: treated as absent.
      const error = validateSchema(properties[key], child, pathOf(key));
      if (error) return error;
    }
  }
  return null;
}

function validateArray(schema, value, path) {
  if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) {
    return `"${path}" tem uma quantidade de itens inválida`;
  }
  for (let index = 0; schema.items && index < value.length; index += 1) {
    const error = validateSchema(schema.items, value[index], `${path}[${index}]`);
    if (error) return error;
  }
  return null;
}

/** Returns a message describing the first problem, or null when valid. */
function validateSchema(schema, value, path = '') {
  if (!TYPE_CHECKS[schema.type](value)) {
    return `"${path || 'arguments'}" deve ser do tipo ${schema.type}`;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    return `"${path}" deve ser um de: ${schema.enum.join(', ')}`;
  }
  if (value < schema.minimum || value > schema.maximum) {
    return `"${path}" deve estar entre ${schema.minimum} e ${schema.maximum}`;
  }
  if (schema.type === 'object') return validateObject(schema, value, path);
  if (schema.type === 'array') return validateArray(schema, value, path);
  return null;
}

// ----------------------------------------------------------------------
// Methods
// ----------------------------------------------------------------------

async function callTool(params, registry) {
  const tool = registry.tools.find((item) => item.name === params?.name);
  if (!tool) {
    throw new RpcError(RPC_ERRORS.INVALID_PARAMS, 'Tool desconhecida. Consulte tools/list.');
  }
  const args = params.arguments ?? {};
  const problem = validateSchema(tool.inputSchema, args);
  if (problem) {
    throw new RpcError(RPC_ERRORS.INVALID_PARAMS, `Argumentos inválidos: ${problem}.`);
  }

  const result = await tool.handler(args);
  return {
    content: [{ type: 'text', text: JSON.stringify(result) }],
    structuredContent: result,
    isError: Boolean(result?.errorCode),
  };
}

async function readResource(params, registry) {
  if (typeof params?.uri !== 'string' || !params.uri) {
    throw new RpcError(RPC_ERRORS.INVALID_PARAMS, '"uri" é obrigatório.');
  }
  const content = await registry.readResource(params.uri);
  if (!content) throw new RpcError(RPC_ERRORS.RESOURCE_NOT_FOUND, 'Recurso não encontrado.');
  return { contents: [content] };
}

const METHODS = {
  initialize: (_params, registry) => ({
    protocolVersion: PROTOCOL_VERSION,
    serverInfo: SERVER_INFO,
    capabilities: { tools: {}, resources: {} },
    ...(registry.instructions ? { instructions: registry.instructions } : {}),
  }),
  ping: () => ({}),
  'tools/list': (_params, registry) => ({
    tools: registry.tools.map(({ handler, ...definition }) => definition),
  }),
  'tools/call': callTool,
  'resources/list': (_params, registry) => ({ resources: registry.resources || [] }),
  'resources/templates/list': (_params, registry) => ({
    resourceTemplates: registry.resourceTemplates || [],
  }),
  'resources/read': readResource,
};

// ----------------------------------------------------------------------

function isValidMessage(message) {
  if (!isPlainObject(message) || message.jsonrpc !== '2.0') return false;
  const hasValidId = typeof message.id === 'string' || Number.isFinite(message.id);
  if (typeof message.method === 'string') return message.id === undefined || hasValidId;
  // Client responses are legal in the transport, even though this server never sends requests.
  return hasValidId && ('result' in message || 'error' in message);
}

/** Returns the JSON-RPC response, or null when the message must not be answered. */
async function handleMessage(message, registry) {
  if (!isValidMessage(message)) {
    return rpcErrorBody(null, RPC_ERRORS.INVALID_REQUEST, 'Requisição JSON-RPC inválida.');
  }
  const { id, method, params } = message;
  if (id === undefined || method === undefined) return null;

  try {
    if (!Object.hasOwn(METHODS, method)) {
      throw new RpcError(RPC_ERRORS.METHOD_NOT_FOUND, 'Método não suportado.');
    }
    return { jsonrpc: '2.0', id, result: await METHODS[method](params, registry) };
  } catch (err) {
    if (err instanceof RpcError) return rpcErrorBody(id, err.code, err.message);
    console.error('MCP request failed:', method, params?.name || '', err?.message || err);
    return rpcErrorBody(
      id,
      RPC_ERRORS.INTERNAL_ERROR,
      'Erro interno. Tente novamente em instantes.'
    );
  }
}

async function dispatchMcpJsonRpc(payload, registry) {
  if (Array.isArray(payload) && payload.length > 0 && payload.length <= MAX_BATCH_SIZE) {
    const responses = [];
    // Sequential, so messages in the same batch keep their order of effects.
    for (const message of payload) {
      const response = await handleMessage(message, registry);
      if (response) responses.push(response);
    }
    return responses.length > 0
      ? { statusCode: 200, body: responses }
      : { statusCode: 202, body: null };
  }

  const body = await handleMessage(payload, registry);
  if (!body) return { statusCode: 202, body: null };
  return { statusCode: body.error?.code === RPC_ERRORS.INVALID_REQUEST ? 400 : 200, body };
}

module.exports = {
  RPC_ERRORS,
  rpcErrorBody,
  dispatchMcpJsonRpc,
};
