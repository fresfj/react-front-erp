const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');

const {
  sendEvolutionText,
  setEvolutionWebhook,
  findEvolutionWebhook,
  normalizeInstanceName,
  createEvolutionInstance,
  logoutEvolutionInstance,
  connectEvolutionInstance,
  EVOLUTION_WEBHOOK_EVENTS,
  normalizeBrWhatsappNumber,
  getEvolutionConnectionState,
} = require('./evolution-client');

const {
  isAiProviderConfigured,
  generateLlmCompletion,
  getDefaultModelForProvider,
} = require('./ai-provider');

const {
  buildSystemPrompt,
  detectHumanHandoff,
  shouldSendAutoReply,
  extractInboundMessage,
  renderAutoReplyMessage,
  evaluateStoreOpenStatus,
  normalizeAutoReplyConfig,
  normalizeAiAssistantConfig,
  buildDeterministicFallbackReply,
} = require('./ai-assistant');

const {
  brPhonesMatch,
  buildN8nTenantSnapshot,
  pushTenantSnapshotToN8n,
  buildCustomerContextPayload,
  buildWhatsappOrderDocument,
} = require('./n8n-sync');

// ----------------------------------------------------------------------

let _firestore;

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

function nowIso() {
  return new Date().toISOString();
}

function formatCurrencyBrl(value) {
  const num = Number(value || 0);
  return `R$ ${num.toFixed(2).replace('.', ',')}`;
}

function formatOrderItemsText(items) {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .map(
      (i) =>
        `• ${i.qty}x ${i.productName} (${formatCurrencyBrl(i.lineTotal || i.qty * i.unitPrice)})${
          i.notes ? ` — Obs: ${i.notes}` : ''
        }`
    )
    .join('\n');
}

const DEFAULT_WHATSAPP_TEMPLATES = {
  orderReceived:
    'Olá, *{{cliente}}*! Recebemos seu pedido *{{codigo}}* na *{{loja}}*.\n\n*Itens:*\n{{itens}}\n\n*Total:* {{total}} ({{modalidade}})\n\nAcompanhe o andamento em tempo real:\n{{link}}',
  orderAccepted:
    '✅ *Pedido {{codigo}} aceito!*\n\nOlá, {{cliente}}! A *{{loja}}* confirmou seu pedido.\nTempo estimado: ~{{tempo}} min.\n\nAcompanhe aqui:\n{{link}}',
  orderPreparing:
    '👨‍🍳 *Pedido {{codigo}} em preparação!*\n\nEstamos preparando tudo com carinho na *{{loja}}*. Em breve avisaremos a próxima etapa!',
  orderOutForDelivery:
    '🛵 *Atualização do pedido {{codigo}}!*\n\n{{statusEntrega}}\n\nQualquer dúvida, estamos à disposição na *{{loja}}*.',
  orderDelivered:
    '🎉 *Pedido {{codigo}} finalizado!*\n\nObrigado por comprar na *{{loja}}*, {{cliente}}! Esperamos que aproveite.{{avaliacao}}',
  orderRejected:
    '❌ *Pedido {{codigo}} não pôde ser atendido.*\n\nOlá, {{cliente}}. Infelizmente a *{{loja}}* precisou recusar seu pedido.{{motivo}}',
  storeOwnerNewOrder:
    '🔔 *Novo Pedido Online {{codigo}}!*\n\n*Cliente:* {{cliente}} ({{telefone}})\n*Modalidade:* {{modalidade}}\n*Total:* {{total}}\n\n*Itens:*\n{{itens}}',
  saleReceipt:
    '🧾 *Comprovante de Compra — {{loja}}*\n\n*Venda:* {{codigo}}\n*Cliente:* {{cliente}}\n\n*Itens:*\n{{itens}}\n\n*Total Pago:* {{total}}\n*Pagamento:* {{pagamento}}\n\nObrigado pela preferência!',
};

const DEFAULT_WHATSAPP_EVENTS = {
  orderReceived: true,
  orderAccepted: true,
  orderPreparing: true,
  orderOutForDelivery: true,
  orderDelivered: true,
  orderRejected: true,
  notifyStoreOwner: true,
  sendReceiptOnSale: false,
};

function renderTemplate(template, vars = {}) {
  return String(template || '').replace(/\{\{(\w+)\}\}/g, (_, key) =>
    vars[key] != null ? String(vars[key]) : ''
  );
}

function assertPlatformAdmin(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required');
  if (request.auth.token.platformAdmin !== true) {
    throw new HttpsError('permission-denied', 'Platform admin only');
  }
}

function assertTenantAdmin(request, enterpriseId) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required');
  if (request.auth.token.platformAdmin === true) return;
  if (request.auth.token.enterpriseId !== enterpriseId) {
    throw new HttpsError('permission-denied', 'Wrong enterprise');
  }
  if (request.auth.token.role === 'admin') return;
  throw new HttpsError('permission-denied', 'Enterprise admin required');
}

function assertTenantAdminOrGestor(request, enterpriseId) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required');
  if (request.auth.token.platformAdmin === true) return;
  if (request.auth.token.enterpriseId !== enterpriseId) {
    throw new HttpsError('permission-denied', 'Wrong enterprise');
  }
  const role = request.auth.token.role;
  if (role === 'admin' || role === 'gestor') return;
  throw new HttpsError('permission-denied', 'Admin or gestor required');
}

function assertTenantPosAccess(request, enterpriseId) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required');
  if (request.auth.token.platformAdmin === true) return;
  if (request.auth.token.enterpriseId !== enterpriseId) {
    throw new HttpsError('permission-denied', 'Wrong enterprise');
  }
  const role = request.auth.token.role;
  if (role === 'admin' || role === 'gestor' || role === 'operador') return;
  throw new HttpsError('permission-denied', 'Insufficient role');
}

async function loadPlanForEnterprise(enterprise) {
  const sub = enterprise.subscription || {};
  if (sub.planId) {
    const snap = await db().doc(`plans/${sub.planId}`).get();
    if (snap.exists) return { id: snap.id, ...snap.data() };
  }
  const code = sub.planCode || 'free';
  const q = await db().collection('plans').where('code', '==', code).limit(1).get();
  if (!q.empty) return { id: q.docs[0].id, ...q.docs[0].data() };
  return { code, entitlements: [] };
}

const DEFAULT_WHATSAPP_WEBHOOK = {
  enabled: false,
  url: '',
  webhookByEvents: false,
  webhookBase64: false,
  events: [],
};

function normalizeWebhookConfig(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WHATSAPP_WEBHOOK };
  const src = raw.webhook && typeof raw.webhook === 'object' ? raw.webhook : raw;
  const rawEvents = Array.isArray(src.events) ? src.events : [];
  return {
    enabled: Boolean(src.enabled),
    url: String(src.url || '').trim(),
    webhookByEvents: Boolean(
      src.webhookByEvents ?? src.webhook_by_events ?? src.byEvents ?? false
    ),
    webhookBase64: Boolean(src.webhookBase64 ?? src.webhook_base64 ?? src.base64 ?? false),
    events: rawEvents.filter((e) => EVOLUTION_WEBHOOK_EVENTS.includes(String(e))),
  };
}

function isWithinGracePeriod(sub) {
  if (!sub || String(sub.status || '').toLowerCase() !== 'past_due') return false;
  if (!sub.graceEndsAt) return true;
  const graceMs = Date.parse(String(sub.graceEndsAt));
  if (Number.isNaN(graceMs)) return true;
  return graceMs > Date.now();
}

function hasActiveUltraWhatsapp(enterprise, plan) {
  if (!enterprise) return false;
  const sub = enterprise.subscription || {};
  const status = String(sub.status || '').toLowerCase();
  const isActiveStatus =
    status === 'active' || status === 'trialing' || isWithinGracePeriod(sub);
  if (!isActiveStatus) return false;

  const planCode = String(plan?.code || sub.planCode || '').toLowerCase();
  const entitlements = Array.isArray(plan?.entitlements) ? plan.entitlements : [];
  return planCode === 'ultra' || entitlements.includes('whatsapp_automation');
}

async function loadEvolutionConfig() {
  const [secretSnap, settingsSnap] = await Promise.all([
    db().doc('platformSecrets/evolution').get(),
    db().doc('platformSettings/evolution').get(),
  ]);
  const secret = secretSnap.exists ? secretSnap.data() || {} : {};
  const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
  return {
    baseUrl: String(secret.baseUrl || settings.baseUrl || '').replace(/\/+$/, ''),
    apiKey: String(secret.apiKey || ''),
  };
}

function extractConnectionState(payload) {
  const raw =
    payload?.instance?.state ||
    payload?.state ||
    payload?.status ||
    '';
  const norm = String(raw).toLowerCase();
  if (norm === 'open' || norm === 'connected') return 'open';
  if (norm === 'connecting' || norm === 'qrcode') return 'connecting';
  return 'close';
}

function extractQrCodeBase64(payload) {
  const raw = payload?.base64 || payload?.qrcode?.base64 || '';
  if (!raw) return null;
  return String(raw).startsWith('data:image') ? String(raw) : `data:image/png;base64,${raw}`;
}

async function writeWhatsappLog(enterpriseId, entry) {
  try {
    await db()
      .collection(`enterprises/${enterpriseId}/whatsappLogs`)
      .add({
        ...entry,
        createdAt: nowIso(),
      });
  } catch (err) {
    console.error('writeWhatsappLog error:', err);
  }
}

/**
 * Disparo automático não-bloqueante de mensagens WhatsApp para eventos da empresa Ultra.
 * Nunca lança erro para o chamador — registra auditoria em whatsappLogs.
 */
async function dispatchEnterpriseWhatsappEvent({
  enterpriseId,
  enterprise,
  event,
  recipientPhone,
  orderId,
  saleId,
  vars = {},
}) {
  try {
    if (!enterpriseId || !recipientPhone) return { status: 'skipped', reason: 'missing_params' };

    let ent = enterprise;
    if (!ent) {
      const snap = await db().doc(`enterprises/${enterpriseId}`).get();
      if (!snap.exists) return { status: 'skipped', reason: 'enterprise_not_found' };
      ent = { id: snap.id, ...snap.data() };
    }

    const wa = ent.whatsappIntegration || {};
    if (wa.enabled !== true || !wa.instanceName) {
      return { status: 'skipped', reason: 'integration_disabled' };
    }

    const events = { ...DEFAULT_WHATSAPP_EVENTS, ...(wa.events || {}) };
    const eventFlagMap = {
      orderReceived: 'orderReceived',
      orderAccepted: 'orderAccepted',
      orderPreparing: 'orderPreparing',
      orderOutForDelivery: 'orderOutForDelivery',
      orderDelivered: 'orderDelivered',
      orderRejected: 'orderRejected',
      storeOwnerNewOrder: 'notifyStoreOwner',
      saleReceipt: 'sendReceiptOnSale',
    };
    const flagKey = eventFlagMap[event];
    if (flagKey && event !== 'saleReceipt' && events[flagKey] === false) {
      return { status: 'skipped', reason: 'event_disabled' };
    }

    const plan = await loadPlanForEnterprise(ent);
    if (!hasActiveUltraWhatsapp(ent, plan)) {
      return { status: 'skipped', reason: 'plan_not_ultra_active' };
    }

    const evo = await loadEvolutionConfig();
    if (!evo.baseUrl || !evo.apiKey) {
      return { status: 'skipped', reason: 'evolution_not_configured' };
    }

    const template = (wa.templates && wa.templates[event]) || DEFAULT_WHATSAPP_TEMPLATES[event];
    if (!template) {
      return { status: 'skipped', reason: 'missing_template' };
    }

    const text = renderTemplate(template, vars);
    const formattedPhone = normalizeBrWhatsappNumber(recipientPhone);
    if (!formattedPhone) {
      return { status: 'skipped', reason: 'invalid_phone' };
    }

    await sendEvolutionText({
      baseUrl: evo.baseUrl,
      apiKey: evo.apiKey,
      instanceName: wa.instanceName,
      number: formattedPhone,
      text,
    });

    await writeWhatsappLog(enterpriseId, {
      event,
      orderId: orderId || null,
      saleId: saleId || null,
      recipientPhone: formattedPhone,
      instanceName: wa.instanceName,
      status: 'sent',
      messagePreview: text.slice(0, 180),
    });

    return { status: 'sent' };
  } catch (err) {
    console.error(`dispatchEnterpriseWhatsappEvent(${event}) error:`, err);
    await writeWhatsappLog(enterpriseId, {
      event,
      orderId: orderId || null,
      saleId: saleId || null,
      recipientPhone: String(recipientPhone || ''),
      status: 'failed',
      errorMessage: String(err?.message || 'Unknown error').slice(0, 300),
    });
    return { status: 'failed', error: String(err?.message || 'Unknown error') };
  }
}

/**
 * Envio direto de texto pela instância WhatsApp da empresa (uso interno, ex.: OTP do MCP).
 * Nunca lança erro. O texto pode conter segredos: não é gravado em whatsappLogs nem no console.
 * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
 */
async function sendDirectWhatsappTextForEnterprise({ enterpriseId, phoneDigits, text } = {}) {
  try {
    if (!enterpriseId || !phoneDigits || !text) return { ok: false, reason: 'missing_params' };
    const number = normalizeBrWhatsappNumber(phoneDigits);
    if (!number) return { ok: false, reason: 'invalid_phone' };

    const snap = await db().doc(`enterprises/${enterpriseId}`).get();
    if (!snap.exists) return { ok: false, reason: 'enterprise_not_found' };
    const enterprise = { id: snap.id, ...snap.data() };

    const wa = enterprise.whatsappIntegration || {};
    if (wa.enabled !== true || !wa.instanceName) {
      return { ok: false, reason: 'integration_disabled' };
    }

    const plan = await loadPlanForEnterprise(enterprise);
    if (!hasActiveUltraWhatsapp(enterprise, plan)) {
      return { ok: false, reason: 'plan_not_ultra_active' };
    }

    const evo = await loadEvolutionConfig();
    if (!evo.baseUrl || !evo.apiKey) return { ok: false, reason: 'evolution_not_configured' };

    await sendEvolutionText({
      baseUrl: evo.baseUrl,
      apiKey: evo.apiKey,
      instanceName: wa.instanceName,
      number,
      text,
    });
    return { ok: true };
  } catch (err) {
    // A mensagem de erro da Evolution pode ecoar o texto enviado; registra só nome/status.
    console.error('sendDirectWhatsappTextForEnterprise error:', err?.name, err?.status || '');
    return { ok: false, reason: 'send_failed' };
  }
}

// ----------------------------------------------------------------------
// Cloud Functions — Platform Admin (Configuração Global Evolution API)
// ----------------------------------------------------------------------

const handlers = {};

handlers.getEvolutionPlatformStatus = async (request) => {
  assertPlatformAdmin(request);
  const evo = await loadEvolutionConfig();
  return {
    baseUrl: evo.baseUrl || 'https://evo.ds3i.com.br',
    apiKeyConfigured: Boolean(evo.apiKey),
  };
};

handlers.updateEvolutionPlatformConfig = async (request) => {
  assertPlatformAdmin(request);
  const baseUrl = String(request.data?.baseUrl || '').trim().replace(/\/+$/, '');
  const apiKey = typeof request.data?.apiKey === 'string' ? request.data.apiKey.trim() : '';

  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    throw new HttpsError('invalid-argument', 'Informe uma URL válida para a Evolution API.');
  }

  const secretRef = db().doc('platformSecrets/evolution');
  const existingSnap = await secretRef.get();
  const existing = existingSnap.exists ? existingSnap.data() || {} : {};
  const finalApiKey = apiKey || String(existing.apiKey || '');

  const timestamp = nowIso();
  await Promise.all([
    secretRef.set(
      {
        baseUrl,
        apiKey: finalApiKey,
        updatedAt: timestamp,
      },
      { merge: true }
    ),
    db()
      .doc('platformSettings/evolution')
      .set(
        {
          baseUrl,
          apiKeyConfigured: Boolean(finalApiKey),
          updatedAt: timestamp,
        },
        { merge: true }
      ),
  ]);

  return {
    baseUrl,
    apiKeyConfigured: Boolean(finalApiKey),
  };
};

// ----------------------------------------------------------------------
// Cloud Functions — Platform Admin (Configuração Global IA WhatsApp)
// ----------------------------------------------------------------------

let _aiPlatformCache = null;
const AI_PLATFORM_CACHE_TTL_MS = 60 * 1000;

async function loadAiPlatformConfig({ bypassCache = false } = {}) {
  if (
    !bypassCache &&
    _aiPlatformCache &&
    Date.now() - _aiPlatformCache.loadedAt < AI_PLATFORM_CACHE_TTL_MS
  ) {
    return _aiPlatformCache.config;
  }

  let data = {};
  try {
    const snap = await db().doc('platformSecrets/aiAssistant').get();
    if (snap.exists) data = snap.data() || {};
  } catch (err) {
    console.warn('loadAiPlatformConfig Firestore read warning:', err?.message);
  }

  const rawProvider = String(data.provider || process.env.AI_PROVIDER || 'gemini')
    .trim()
    .toLowerCase();
  const provider = rawProvider === 'openai' ? 'openai' : 'gemini';
  const apiKey = String(
    data.apiKey ||
      process.env.AI_API_KEY ||
      (provider === 'openai' ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY) ||
      ''
  ).trim();
  const model = String(data.model || process.env.AI_MODEL || '').trim();
  const inboundWebhookUrl = String(
    data.inboundWebhookUrl || process.env.WHATSAPP_INBOUND_WEBHOOK_URL || ''
  ).trim();
  const storefrontBaseUrl = String(
    data.storefrontBaseUrl || process.env.PUBLIC_STOREFRONT_BASE_URL || 'https://app.ds3i.com.br'
  )
    .trim()
    .replace(/\/+$/, '');
  const n8nSyncWebhookUrl = String(
    data.n8nSyncWebhookUrl || process.env.N8N_WHATSAPP_SYNC_WEBHOOK_URL || ''
  ).trim();
  const n8nSyncSecret = String(
    data.n8nSyncSecret || process.env.N8N_WHATSAPP_SYNC_SECRET || ''
  ).trim();

  const config = {
    provider,
    apiKey,
    model,
    effectiveModel: model || getDefaultModelForProvider(provider),
    apiKeyConfigured: Boolean(apiKey),
    inboundWebhookUrl,
    storefrontBaseUrl,
    n8nSyncWebhookUrl,
    n8nSyncSecret,
    n8nSyncSecretConfigured: Boolean(n8nSyncSecret),
  };

  _aiPlatformCache = { loadedAt: Date.now(), config };
  return config;
}

handlers.getAiPlatformStatus = async (request) => {
  assertPlatformAdmin(request);
  const cfg = await loadAiPlatformConfig({ bypassCache: true });
  return {
    provider: cfg.provider,
    model: cfg.model,
    effectiveModel: cfg.effectiveModel,
    apiKeyConfigured: cfg.apiKeyConfigured,
    inboundWebhookUrl: cfg.inboundWebhookUrl,
    storefrontBaseUrl: cfg.storefrontBaseUrl,
    n8nSyncWebhookUrl: cfg.n8nSyncWebhookUrl,
    n8nSyncSecretConfigured: cfg.n8nSyncSecretConfigured,
  };
};

handlers.updateAiPlatformConfig = async (request) => {
  assertPlatformAdmin(request);
  const rawProvider = String(request.data?.provider || 'gemini')
    .trim()
    .toLowerCase();
  const provider = rawProvider === 'openai' ? 'openai' : 'gemini';
  const model = typeof request.data?.model === 'string' ? request.data.model.trim().slice(0, 80) : '';
  const apiKeyInput =
    typeof request.data?.apiKey === 'string' ? request.data.apiKey.trim() : '';
  const inboundWebhookUrl =
    typeof request.data?.inboundWebhookUrl === 'string'
      ? request.data.inboundWebhookUrl.trim()
      : '';
  const storefrontBaseUrl =
    typeof request.data?.storefrontBaseUrl === 'string'
      ? request.data.storefrontBaseUrl.trim().replace(/\/+$/, '')
      : '';
  const n8nSyncWebhookUrl =
    typeof request.data?.n8nSyncWebhookUrl === 'string'
      ? request.data.n8nSyncWebhookUrl.trim()
      : '';
  const n8nSyncSecretInput =
    typeof request.data?.n8nSyncSecret === 'string'
      ? request.data.n8nSyncSecret.trim()
      : '';

  if (inboundWebhookUrl && !/^https?:\/\/.+/i.test(inboundWebhookUrl)) {
    throw new HttpsError(
      'invalid-argument',
      'Informe uma URL válida (http:// ou https://) para o Webhook de Atendimento.'
    );
  }
  if (storefrontBaseUrl && !/^https?:\/\/.+/i.test(storefrontBaseUrl)) {
    throw new HttpsError(
      'invalid-argument',
      'Informe uma URL válida (http:// ou https://) para o domínio do Cardápio Online.'
    );
  }
  if (n8nSyncWebhookUrl && !/^https?:\/\/.+/i.test(n8nSyncWebhookUrl)) {
    throw new HttpsError(
      'invalid-argument',
      'Informe uma URL válida (http:// ou https://) para o Webhook de Sync n8n.'
    );
  }

  const secretRef = db().doc('platformSecrets/aiAssistant');
  const existingSnap = await secretRef.get();
  const existing = existingSnap.exists ? existingSnap.data() || {} : {};
  const finalApiKey = apiKeyInput || String(existing.apiKey || '');
  const finalN8nSyncSecret = n8nSyncSecretInput || String(existing.n8nSyncSecret || '');

  const timestamp = nowIso();
  await Promise.all([
    secretRef.set(
      {
        provider,
        model,
        apiKey: finalApiKey,
        inboundWebhookUrl,
        storefrontBaseUrl,
        n8nSyncWebhookUrl,
        n8nSyncSecret: finalN8nSyncSecret,
        updatedAt: timestamp,
      },
      { merge: true }
    ),
    db()
      .doc('platformSettings/aiAssistant')
      .set(
        {
          provider,
          model,
          effectiveModel: model || getDefaultModelForProvider(provider),
          apiKeyConfigured: Boolean(finalApiKey),
          inboundWebhookUrl,
          storefrontBaseUrl,
          n8nSyncWebhookUrl,
          n8nSyncSecretConfigured: Boolean(finalN8nSyncSecret),
          updatedAt: timestamp,
        },
        { merge: true }
      ),
  ]);

  _aiPlatformCache = null;

  return {
    provider,
    model,
    effectiveModel: model || getDefaultModelForProvider(provider),
    apiKeyConfigured: Boolean(finalApiKey),
    inboundWebhookUrl,
    storefrontBaseUrl,
    n8nSyncWebhookUrl,
    n8nSyncSecretConfigured: Boolean(finalN8nSyncSecret),
  };
};

handlers.testAiPlatformConnection = async (request) => {
  assertPlatformAdmin(request);
  const cfg = await loadAiPlatformConfig({ bypassCache: true });
  if (!cfg.apiKeyConfigured) {
    throw new HttpsError(
      'failed-precondition',
      'Salve primeiro uma API Key (Gemini ou OpenAI) antes de testar a conexão.'
    );
  }

  try {
    const completion = await generateLlmCompletion({
      systemPrompt: 'Você é um verificador de saúde. Responda em uma frase curta em Português.',
      messages: [{ role: 'user', content: 'Responda apenas: Conexão com IA ativa!' }],
      temperature: 0,
      maxTokens: 40,
      providerOverride: cfg,
    });
    return {
      ok: true,
      provider: completion.provider,
      model: completion.model,
      replyPreview: completion.text.slice(0, 160),
    };
  } catch (err) {
    throw new HttpsError(
      'internal',
      `Falha ao conectar em ${cfg.provider} (${cfg.effectiveModel}): ${err.message}`
    );
  }
};

// ----------------------------------------------------------------------
// Cloud Functions — Tenant Ultra (Instância, QR Code, Config & Logs)
// ----------------------------------------------------------------------

async function loadAndAssertUltraEnterprise(enterpriseId) {
  const entRef = db().doc(`enterprises/${enterpriseId}`);
  const entSnap = await entRef.get();
  if (!entSnap.exists) throw new HttpsError('not-found', 'Empresa não encontrada.');
  const enterprise = { id: entSnap.id, ...entSnap.data() };
  const plan = await loadPlanForEnterprise(enterprise);
  if (!hasActiveUltraWhatsapp(enterprise, plan)) {
    throw new HttpsError(
      'permission-denied',
      'Recurso exclusivo para empresas com Plano Ultra ativo.'
    );
  }
  return { entRef, enterprise, plan };
}

handlers.getEvolutionClientSession = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantAdmin(request, enterpriseId);

  const { enterprise } = await loadAndAssertUltraEnterprise(enterpriseId);
  const evo = await loadEvolutionConfig();
  if (!evo.baseUrl || !evo.apiKey) {
    throw new HttpsError(
      'failed-precondition',
      'Evolution API ainda não foi configurada pelo administrador da plataforma.'
    );
  }
  const existingWa = enterprise.whatsappIntegration || {};
  const instanceName =
    existingWa.instanceName ||
    normalizeInstanceName(enterprise.tradeName || enterprise.name, enterpriseId);

  return {
    baseUrl: evo.baseUrl,
    apiKey: evo.apiKey,
    instanceName,
  };
};

handlers.connectEnterpriseWhatsapp = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantAdmin(request, enterpriseId);

  const { entRef, enterprise } = await loadAndAssertUltraEnterprise(enterpriseId);
  const evo = await loadEvolutionConfig();
  if (!evo.baseUrl || !evo.apiKey) {
    throw new HttpsError(
      'failed-precondition',
      'Evolution API ainda não foi configurada pelo administrador da plataforma.'
    );
  }

  const existingWa = enterprise.whatsappIntegration || {};
  const instanceName =
    existingWa.instanceName ||
    normalizeInstanceName(enterprise.tradeName || enterprise.name, enterpriseId);

  let qrcodeBase64 = null;
  let pairingCode = null;
  let state = 'connecting';

  try {
    const stateRes = await getEvolutionConnectionState({
      baseUrl: evo.baseUrl,
      apiKey: evo.apiKey,
      instanceName,
    });
    state = extractConnectionState(stateRes);
    if (state !== 'open') {
      const connRes = await connectEvolutionInstance({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName,
      });
      qrcodeBase64 = extractQrCodeBase64(connRes);
      pairingCode = connRes?.pairingCode || null;
    }
  } catch (err) {
    // Instância ainda não existe — cria com groupsIgnore: true
    try {
      const createRes = await createEvolutionInstance({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName,
      });
      qrcodeBase64 = extractQrCodeBase64(createRes);
      pairingCode = createRes?.qrcode?.pairingCode || createRes?.pairingCode || null;
      state = qrcodeBase64 ? 'connecting' : extractConnectionState(createRes);
      if (!qrcodeBase64 && state !== 'open') {
        const connRes = await connectEvolutionInstance({
          baseUrl: evo.baseUrl,
          apiKey: evo.apiKey,
          instanceName,
        });
        qrcodeBase64 = extractQrCodeBase64(connRes);
        pairingCode = connRes?.pairingCode || null;
      }
    } catch (createErr) {
      console.error('connectEnterpriseWhatsapp create error:', createErr);
      throw new HttpsError(
        'internal',
        `Não foi possível conectar à Evolution API: ${createErr.message}`
      );
    }
  }

  // Se já houver webhook salvo no Firestore, sincroniza na Evolution API
  if (existingWa.webhook && existingWa.webhook.url) {
    try {
      await setEvolutionWebhook({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName,
        webhook: normalizeWebhookConfig(existingWa.webhook),
      });
    } catch (whErr) {
      console.warn('connectEnterpriseWhatsapp webhook sync skipped:', whErr?.message);
    }
  }

  const timestamp = nowIso();
  await entRef.set(
    {
      whatsappIntegration: {
        enabled: existingWa.enabled !== false,
        instanceName,
        connectionStatus: state,
        groupsIgnore: true,
        events: { ...DEFAULT_WHATSAPP_EVENTS, ...(existingWa.events || {}) },
        ...(existingWa.ownerAlertPhone ? { ownerAlertPhone: existingWa.ownerAlertPhone } : {}),
        ...(existingWa.templates ? { templates: existingWa.templates } : {}),
        ...(existingWa.webhook ? { webhook: normalizeWebhookConfig(existingWa.webhook) } : {}),
        ...(state === 'open' ? { connectedAt: existingWa.connectedAt || timestamp } : {}),
        updatedAt: timestamp,
      },
      updatedAt: timestamp,
    },
    { merge: true }
  );

  return {
    instanceName,
    state,
    qrcodeBase64,
    pairingCode,
  };
};

handlers.getEnterpriseWhatsappStatus = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantPosAccess(request, enterpriseId);

  const entRef = db().doc(`enterprises/${enterpriseId}`);
  const entSnap = await entRef.get();
  if (!entSnap.exists) throw new HttpsError('not-found', 'Empresa não encontrada.');
  const enterprise = { id: entSnap.id, ...entSnap.data() };
  const plan = await loadPlanForEnterprise(enterprise);
  const eligible = hasActiveUltraWhatsapp(enterprise, plan);
  const wa = enterprise.whatsappIntegration || {};
  const instanceName =
    wa.instanceName ||
    normalizeInstanceName(enterprise.tradeName || enterprise.name, enterpriseId);

  const savedWebhook = normalizeWebhookConfig(wa.webhook);
  const autoReply = normalizeAutoReplyConfig(wa.autoReply);
  const aiAssistant = normalizeAiAssistantConfig(wa.aiAssistant);
  const storeName = String(enterprise.tradeName || enterprise.name || '');
  const storeSlug = String(enterprise.onlineStore?.slug || '');
  const aiPlatform = await loadAiPlatformConfig();
  const inboundWebhookUrl = aiPlatform.inboundWebhookUrl;

  if (!eligible || !wa.instanceName) {
    return {
      eligible,
      instanceName,
      state: 'close',
      enabled: wa.enabled === true,
      groupsIgnore: true,
      events: { ...DEFAULT_WHATSAPP_EVENTS, ...(wa.events || {}) },
      ownerAlertPhone: wa.ownerAlertPhone || '',
      templates: { ...DEFAULT_WHATSAPP_TEMPLATES, ...(wa.templates || {}) },
      webhook: savedWebhook,
      autoReply,
      aiAssistant,
      storeName,
      storeSlug,
      inboundWebhookUrl,
      aiProviderConfigured: aiPlatform.apiKeyConfigured,
    };
  }

  const evo = await loadEvolutionConfig();
  let state = wa.connectionStatus || 'close';
  let webhook = savedWebhook;

  if (evo.baseUrl && evo.apiKey) {
    try {
      const stateRes = await getEvolutionConnectionState({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName,
      });
      state = extractConnectionState(stateRes);
      if (state !== wa.connectionStatus) {
        await entRef.set(
          {
            whatsappIntegration: {
              ...wa,
              connectionStatus: state,
              ...(state === 'open' && !wa.connectedAt ? { connectedAt: nowIso() } : {}),
              updatedAt: nowIso(),
            },
          },
          { merge: true }
        );
      }
    } catch {
      state = 'close';
    }

    try {
      const whRes = await findEvolutionWebhook({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName,
      });
      if (whRes && typeof whRes === 'object' && (whRes.url || whRes.webhook?.url)) {
        webhook = normalizeWebhookConfig(whRes);
      }
    } catch {
      // keep savedWebhook from Firestore
    }
  }

  return {
    eligible,
    instanceName,
    state,
    enabled: wa.enabled === true,
    groupsIgnore: true,
    events: { ...DEFAULT_WHATSAPP_EVENTS, ...(wa.events || {}) },
    ownerAlertPhone: wa.ownerAlertPhone || '',
    templates: { ...DEFAULT_WHATSAPP_TEMPLATES, ...(wa.templates || {}) },
    webhook,
    autoReply,
    aiAssistant,
    storeName,
    storeSlug,
    inboundWebhookUrl,
    aiProviderConfigured: aiPlatform.apiKeyConfigured,
  };
};

handlers.saveEnterpriseWhatsappWebhook = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantAdmin(request, enterpriseId);

  const { entRef, enterprise } = await loadAndAssertUltraEnterprise(enterpriseId);
  const webhook = normalizeWebhookConfig(request.data?.webhook);

  if (webhook.enabled && !/^https?:\/\/.+/i.test(webhook.url)) {
    throw new HttpsError(
      'invalid-argument',
      'Informe uma URL válida iniciando com http:// ou https:// para ativar o webhook.'
    );
  }

  const existingWa = enterprise.whatsappIntegration || {};
  const instanceName =
    existingWa.instanceName ||
    normalizeInstanceName(enterprise.tradeName || enterprise.name, enterpriseId);

  const timestamp = nowIso();
  await entRef.set(
    {
      whatsappIntegration: {
        ...existingWa,
        instanceName,
        groupsIgnore: true,
        webhook,
        updatedAt: timestamp,
      },
      updatedAt: timestamp,
    },
    { merge: true }
  );

  let syncedToEvolution = false;
  let syncWarning = null;
  const evo = await loadEvolutionConfig();
  if (evo.baseUrl && evo.apiKey) {
    try {
      await setEvolutionWebhook({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName,
        webhook,
      });
      syncedToEvolution = true;
    } catch (err) {
      syncWarning =
        err?.status === 404
          ? 'Webhook salvo! Ele será aplicado automaticamente na Evolution API assim que você conectar o WhatsApp.'
          : `Webhook salvo no ERP, mas a Evolution API retornou: ${err?.message || 'erro desconhecido'}`;
    }
  }

  return {
    saved: true,
    syncedToEvolution,
    syncWarning,
    webhook,
  };
};

handlers.disconnectEnterpriseWhatsapp = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantAdmin(request, enterpriseId);

  const { entRef, enterprise } = await loadAndAssertUltraEnterprise(enterpriseId);
  const wa = enterprise.whatsappIntegration || {};
  if (!wa.instanceName) return { disconnected: true };

  const evo = await loadEvolutionConfig();
  if (evo.baseUrl && evo.apiKey) {
    try {
      await logoutEvolutionInstance({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName: wa.instanceName,
      });
    } catch (err) {
      console.error('disconnectEnterpriseWhatsapp logout warning:', err.message);
    }
  }

  await entRef.set(
    {
      whatsappIntegration: {
        ...wa,
        connectionStatus: 'close',
        updatedAt: nowIso(),
      },
      updatedAt: nowIso(),
    },
    { merge: true }
  );

  return { disconnected: true };
};

async function syncEnterpriseWhatsappToN8n(enterpriseId) {
  try {
    const aiPlatform = await loadAiPlatformConfig({ bypassCache: true });
    if (!aiPlatform.n8nSyncWebhookUrl) {
      return { n8nSynced: false, n8nSyncWarning: null };
    }
    const [entSnap, storeContext] = await Promise.all([
      db().doc(`enterprises/${enterpriseId}`).get(),
      loadStoreContext(enterpriseId, { bypassCache: true }),
    ]);
    if (!entSnap.exists) {
      return { n8nSynced: false, n8nSyncWarning: 'Empresa não encontrada para sync n8n.' };
    }
    const snapshot = buildN8nTenantSnapshot({
      enterpriseId,
      enterprise: entSnap.data() || {},
      storeContext,
      nowIso: nowIso(),
    });
    const res = await pushTenantSnapshotToN8n({
      syncUrl: aiPlatform.n8nSyncWebhookUrl,
      syncSecret: aiPlatform.n8nSyncSecret,
      snapshot,
    });
    return { n8nSynced: res.synced, n8nSyncWarning: res.warning };
  } catch (err) {
    return {
      n8nSynced: false,
      n8nSyncWarning: String(err?.message || 'Erro ao sincronizar com n8n'),
    };
  }
}

handlers.saveEnterpriseWhatsappSettings = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantAdmin(request, enterpriseId);

  const { entRef, enterprise } = await loadAndAssertUltraEnterprise(enterpriseId);
  const existingWa = enterprise.whatsappIntegration || {};
  const input = request.data?.settings || {};

  const instanceName =
    existingWa.instanceName ||
    normalizeInstanceName(enterprise.tradeName || enterprise.name, enterpriseId);

  const cleanEvents = { ...DEFAULT_WHATSAPP_EVENTS };
  if (input.events && typeof input.events === 'object') {
    Object.keys(DEFAULT_WHATSAPP_EVENTS).forEach((k) => {
      if (typeof input.events[k] === 'boolean') {
        cleanEvents[k] = input.events[k];
      }
    });
  }

  const cleanTemplates = {};
  if (input.templates && typeof input.templates === 'object') {
    Object.keys(DEFAULT_WHATSAPP_TEMPLATES).forEach((k) => {
      if (typeof input.templates[k] === 'string' && input.templates[k].trim()) {
        cleanTemplates[k] = input.templates[k].trim().slice(0, 1000);
      }
    });
  }

  const cleanAutoReply =
    input.autoReply !== undefined
      ? normalizeAutoReplyConfig(input.autoReply)
      : normalizeAutoReplyConfig(existingWa.autoReply);

  const cleanAiAssistant =
    input.aiAssistant !== undefined
      ? normalizeAiAssistantConfig(input.aiAssistant)
      : normalizeAiAssistantConfig(existingWa.aiAssistant);

  const timestamp = nowIso();
  await Promise.all([
    entRef.set(
      {
        whatsappIntegration: {
          ...existingWa,
          enabled: input.enabled === true,
          instanceName,
          groupsIgnore: true,
          events: cleanEvents,
          ownerAlertPhone:
            typeof input.ownerAlertPhone === 'string' ? input.ownerAlertPhone.trim() : '',
          templates: cleanTemplates,
          autoReply: cleanAutoReply,
          aiAssistant: cleanAiAssistant,
          updatedAt: timestamp,
        },
        updatedAt: timestamp,
      },
      { merge: true }
    ),
    db()
      .doc(`whatsappInstances/${instanceName}`)
      .set({ enterpriseId, instanceName, updatedAt: timestamp }, { merge: true }),
  ]);

  const { n8nSynced, n8nSyncWarning } = await syncEnterpriseWhatsappToN8n(enterpriseId);
  return { saved: true, n8nSynced, n8nSyncWarning };
};

handlers.sendTestWhatsappMessage = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const phone = String(request.data?.phone || '').trim();
  if (!enterpriseId || !phone) {
    throw new HttpsError('invalid-argument', 'Informe o telefone de destino.');
  }
  assertTenantAdmin(request, enterpriseId);

  const { enterprise } = await loadAndAssertUltraEnterprise(enterpriseId);
  const wa = enterprise.whatsappIntegration || {};
  if (!wa.instanceName) {
    throw new HttpsError('failed-precondition', 'Conecte o WhatsApp da loja antes de testar.');
  }

  const evo = await loadEvolutionConfig();
  if (!evo.baseUrl || !evo.apiKey) {
    throw new HttpsError('failed-precondition', 'Evolution API não configurada na plataforma.');
  }

  const storeName = String(enterprise.tradeName || enterprise.name || 'Sua Loja');
  const storeSlug = String(enterprise.onlineStore?.slug || '').trim();
  const menuUrl = storeSlug ? `https://app.ds3i.com.br/p/${storeSlug}` : '';
  const text = `✅ Teste de integração WhatsApp *${storeName}* (Instância ${wa.instanceName}) realizado com sucesso!${
    menuUrl ? `\n\nVeja nosso cardápio online:\n${menuUrl}` : ''
  }`;

  try {
    await sendEvolutionText({
      baseUrl: evo.baseUrl,
      apiKey: evo.apiKey,
      instanceName: wa.instanceName,
      number: phone,
      text,
    });
    await writeWhatsappLog(enterpriseId, {
      event: 'test',
      recipientPhone: normalizeBrWhatsappNumber(phone),
      instanceName: wa.instanceName,
      status: 'sent',
      messagePreview: text,
    });
    return { sent: true };
  } catch (err) {
    await writeWhatsappLog(enterpriseId, {
      event: 'test',
      recipientPhone: normalizeBrWhatsappNumber(phone) || phone,
      instanceName: wa.instanceName,
      status: 'failed',
      errorMessage: String(err?.message || 'Erro ao enviar teste'),
    });
    throw new HttpsError('internal', `Falha no envio: ${err.message}`);
  }
};

handlers.listEnterpriseWhatsappLogs = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantPosAccess(request, enterpriseId);

  const snap = await db()
    .collection(`enterprises/${enterpriseId}/whatsappLogs`)
    .orderBy('createdAt', 'desc')
    .limit(30)
    .get();

  return {
    logs: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
  };
};

handlers.sendSaleReceiptWhatsapp = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const saleId = String(request.data?.saleId || '').trim();
  const phoneOverride = typeof request.data?.phone === 'string' ? request.data.phone.trim() : '';

  if (!enterpriseId || !saleId) {
    throw new HttpsError('invalid-argument', 'enterpriseId and saleId required');
  }
  assertTenantPosAccess(request, enterpriseId);

  const { enterprise } = await loadAndAssertUltraEnterprise(enterpriseId);
  const saleSnap = await db().doc(`enterprises/${enterpriseId}/sales/${saleId}`).get();
  if (!saleSnap.exists) throw new HttpsError('not-found', 'Venda não encontrada.');

  const sale = saleSnap.data() || {};
  const targetPhone = phoneOverride || String(sale.customerPhone || '');
  if (!normalizeBrWhatsappNumber(targetPhone)) {
    throw new HttpsError('invalid-argument', 'Informe um número de WhatsApp válido com DDD.');
  }

  const wa = enterprise.whatsappIntegration || {};
  if (!wa.instanceName) {
    throw new HttpsError('failed-precondition', 'WhatsApp da empresa ainda não está conectado.');
  }

  const evo = await loadEvolutionConfig();
  if (!evo.baseUrl || !evo.apiKey) {
    throw new HttpsError('failed-precondition', 'Evolution API não configurada na plataforma.');
  }

  const storeName = String(enterprise.tradeName || enterprise.name || 'Loja');
  const paymentLabels = {
    pix: 'PIX',
    cash: 'Dinheiro',
    credit_card: 'Cartão de Crédito',
    debit_card: 'Cartão de Débito',
    store_credit: 'Vale-Troca',
    credit_tab: 'Crediário',
  };
  const paymentsStr = Array.isArray(sale.payments)
    ? sale.payments.map((p) => paymentLabels[p.method] || p.method).join(', ')
    : '—';

  const template =
    (wa.templates && wa.templates.saleReceipt) || DEFAULT_WHATSAPP_TEMPLATES.saleReceipt;
  const text = renderTemplate(template, {
    loja: storeName,
    codigo: sale.code || saleId,
    cliente: sale.customerName || 'Cliente',
    itens: formatOrderItemsText(sale.items || []),
    total: formatCurrencyBrl(sale.total),
    pagamento: paymentsStr,
  });

  try {
    await sendEvolutionText({
      baseUrl: evo.baseUrl,
      apiKey: evo.apiKey,
      instanceName: wa.instanceName,
      number: targetPhone,
      text,
    });
    await writeWhatsappLog(enterpriseId, {
      event: 'saleReceipt',
      saleId,
      recipientPhone: normalizeBrWhatsappNumber(targetPhone),
      instanceName: wa.instanceName,
      status: 'sent',
      messagePreview: text.slice(0, 180),
    });
    return { sent: true };
  } catch (err) {
    await writeWhatsappLog(enterpriseId, {
      event: 'saleReceipt',
      saleId,
      recipientPhone: normalizeBrWhatsappNumber(targetPhone) || targetPhone,
      instanceName: wa.instanceName,
      status: 'failed',
      errorMessage: String(err?.message || 'Erro ao enviar comprovante'),
    });
    throw new HttpsError('internal', `Não foi possível enviar no WhatsApp: ${err.message}`);
  }
};

// ----------------------------------------------------------------------
// AI Assistant & Inbound Attendance Webhook (Evolution API MESSAGES_UPSERT)
// ----------------------------------------------------------------------

const STORE_CONTEXT_CACHE = new Map();
const STORE_CONTEXT_TTL_MS = 60 * 1000;

async function loadStoreContext(enterpriseId, { bypassCache = false } = {}) {
  const cached = STORE_CONTEXT_CACHE.get(enterpriseId);
  if (!bypassCache && cached && Date.now() - cached.loadedAt < STORE_CONTEXT_TTL_MS) {
    const hours = evaluateStoreOpenStatus(cached.openingHours);
    return { ...cached.context, isOpen: hours.isOpen, hoursSummary: hours.summary };
  }

  const [entSnap, prodSnap] = await Promise.all([
    db().doc(`enterprises/${enterpriseId}`).get(),
    db()
      .collection(`enterprises/${enterpriseId}/products`)
      .where('active', '==', true)
      .limit(80)
      .get(),
  ]);

  const ent = entSnap.exists ? entSnap.data() || {} : {};
  const onlineStore = ent.onlineStore || {};
  const storeName = String(ent.tradeName || ent.name || 'Nossa Loja');
  const slug = String(onlineStore.slug || '').trim();
  const aiPlatform = await loadAiPlatformConfig();
  const baseStorefront = String(
    aiPlatform.storefrontBaseUrl || process.env.PUBLIC_STOREFRONT_BASE_URL || 'https://app.ds3i.com.br'
  ).replace(/\/+$/, '');
  const catalogUrl = slug ? `${baseStorefront}/p/${slug}` : '';

  const openingHours = Array.isArray(onlineStore.openingHours) ? onlineStore.openingHours : [];
  const hours = evaluateStoreOpenStatus(openingHours);

  const products = [];
  prodSnap.forEach((docSnap) => {
    const p = docSnap.data() || {};
    if (p.availableOnline === false) return;
    if (p.type === 'raw') return;
    products.push({
      name: String(p.name || '').trim(),
      category: String(p.category || '').trim(),
      price: Number(p.salePrice || 0),
      description: String(p.description || '').trim().slice(0, 120),
    });
  });

  const context = {
    enterpriseId,
    storeName,
    slug,
    catalogUrl,
    isOpen: hours.isOpen,
    hoursSummary: hours.summary,
    estimatedMinutes: Number(onlineStore.estimatedMinutes || 35),
    acceptDelivery: onlineStore.acceptDelivery !== false,
    acceptPickup: onlineStore.acceptPickup !== false,
    defaultDeliveryFee: Number(onlineStore.defaultDeliveryFee || ent.defaultDeliveryFee || 0),
    paymentMethods: Array.isArray(onlineStore.paymentMethodsOnDelivery)
      ? onlineStore.paymentMethodsOnDelivery
      : ['pix', 'cash', 'credit_card', 'debit_card'],
    products: products.slice(0, 40),
  };

  STORE_CONTEXT_CACHE.set(enterpriseId, {
    loadedAt: Date.now(),
    openingHours,
    context,
  });

  return context;
}

handlers.simulateWhatsappAssistant = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const message = String(request.data?.message || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  if (!message) throw new HttpsError('invalid-argument', 'message required');
  assertTenantPosAccess(request, enterpriseId);

  const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
  if (!entSnap.exists) throw new HttpsError('not-found', 'Empresa não encontrada.');
  const wa = entSnap.data()?.whatsappIntegration || {};

  const aiConfig = normalizeAiAssistantConfig(request.data?.draftAiAssistant ?? wa.aiAssistant);
  const autoReplyConfig = normalizeAutoReplyConfig(request.data?.draftAutoReply ?? wa.autoReply);
  const historyRaw = Array.isArray(request.data?.history) ? request.data.history : [];
  const history = historyRaw
    .slice(-6)
    .map((m) => ({
      role: m?.role === 'assistant' ? 'assistant' : 'user',
      content: String(m?.content || '').slice(0, 600),
    }))
    .filter((m) => m.content);

  const storeContext = await loadStoreContext(enterpriseId, { bypassCache: true });

  const handoff = detectHumanHandoff(message, aiConfig.humanHandoffMode, 0);
  if (handoff.shouldHandoff) {
    return {
      reply: `Entendi! Vou chamar um atendente humano da *${storeContext.storeName}* para continuar seu atendimento por aqui.`,
      usedFallback: false,
      handoffTriggered: true,
      provider: 'handoff',
      model: 'rule',
    };
  }

  const aiPlatform = await loadAiPlatformConfig();
  if (!isAiProviderConfigured(aiPlatform)) {
    return {
      reply: buildDeterministicFallbackReply(storeContext, autoReplyConfig, message),
      usedFallback: true,
      fallbackReason:
        'Chave de IA não configurada na plataforma (Platform Admin > IA da Plataforma). Exibindo prévia determinística baseada no catálogo real da loja.',
      handoffTriggered: false,
      provider: 'fallback',
      model: 'deterministic',
    };
  }

  try {
    const systemPrompt = buildSystemPrompt(storeContext, aiConfig);
    const completion = await generateLlmCompletion({
      systemPrompt,
      messages: [...history, { role: 'user', content: message }],
      temperature: aiConfig.tone === 'professional' ? 0.25 : 0.45,
      maxTokens: 320,
      providerOverride: aiPlatform,
    });
    return {
      reply: completion.text,
      usedFallback: false,
      handoffTriggered: false,
      provider: completion.provider,
      model: completion.model,
    };
  } catch (err) {
    console.error('simulateWhatsappAssistant LLM error:', err);
    return {
      reply: buildDeterministicFallbackReply(storeContext, autoReplyConfig, message),
      usedFallback: true,
      fallbackReason: String(err?.message || 'Falha temporária no provedor de IA'),
      handoffTriggered: false,
      provider: 'fallback',
      model: 'deterministic',
    };
  }
};

handlers.enableWhatsappAttendanceWebhook = async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  if (!enterpriseId) throw new HttpsError('invalid-argument', 'enterpriseId required');
  assertTenantAdmin(request, enterpriseId);

  const aiPlatform = await loadAiPlatformConfig();
  const inboundUrl = String(
    request.data?.webhookUrl ||
      aiPlatform.inboundWebhookUrl ||
      process.env.WHATSAPP_INBOUND_WEBHOOK_URL ||
      ''
  ).trim();
  if (!inboundUrl || !/^https?:\/\/.+/i.test(inboundUrl)) {
    throw new HttpsError(
      'failed-precondition',
      'Configure a URL do Webhook de Atendimento (whatsappInboundWebhook) no painel IA da Plataforma.'
    );
  }

  const { entRef, enterprise } = await loadAndAssertUltraEnterprise(enterpriseId);
  const existingWa = enterprise.whatsappIntegration || {};
  const instanceName =
    existingWa.instanceName ||
    normalizeInstanceName(enterprise.tradeName || enterprise.name, enterpriseId);

  const webhook = normalizeWebhookConfig({
    enabled: true,
    url: inboundUrl,
    webhookByEvents: false,
    webhookBase64: false,
    events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE'],
  });

  const timestamp = nowIso();
  await Promise.all([
    entRef.set(
      {
        whatsappIntegration: {
          ...existingWa,
          instanceName,
          groupsIgnore: true,
          webhook,
          updatedAt: timestamp,
        },
        updatedAt: timestamp,
      },
      { merge: true }
    ),
    db()
      .doc(`whatsappInstances/${instanceName}`)
      .set({ enterpriseId, instanceName, updatedAt: timestamp }, { merge: true }),
  ]);

  let syncedToEvolution = false;
  let syncWarning = null;
  const evo = await loadEvolutionConfig();
  if (evo.baseUrl && evo.apiKey) {
    try {
      await setEvolutionWebhook({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName,
        webhook,
      });
      syncedToEvolution = true;
    } catch (err) {
      syncWarning = String(err?.message || 'Erro ao sincronizar webhook na Evolution API');
    }
  }

  const { n8nSynced, n8nSyncWarning } = await syncEnterpriseWhatsappToN8n(enterpriseId);
  return { webhook, syncedToEvolution, syncWarning, n8nSynced, n8nSyncWarning };
};

async function resolveEnterpriseIdByInstance(instanceName) {
  const idxSnap = await db().doc(`whatsappInstances/${instanceName}`).get();
  if (idxSnap.exists && idxSnap.data()?.enterpriseId) {
    return String(idxSnap.data().enterpriseId);
  }
  const q = await db()
    .collection('enterprises')
    .where('whatsappIntegration.instanceName', '==', instanceName)
    .limit(1)
    .get();
  if (q.empty) return null;
  const enterpriseId = q.docs[0].id;
  await db()
    .doc(`whatsappInstances/${instanceName}`)
    .set({ enterpriseId, instanceName, updatedAt: nowIso() }, { merge: true });
  return enterpriseId;
}

async function handleEvolutionInboundWebhook(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const inbound = extractInboundMessage(req.body);
    if (!inbound) {
      res.status(200).json({ ok: true, skipped: 'ignored_event_or_sender' });
      return;
    }

    const enterpriseId = await resolveEnterpriseIdByInstance(inbound.instanceName);
    if (!enterpriseId) {
      res.status(200).json({ ok: true, skipped: 'unknown_instance' });
      return;
    }

    const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
    if (!entSnap.exists) {
      res.status(200).json({ ok: true, skipped: 'enterprise_not_found' });
      return;
    }

    const enterprise = entSnap.data() || {};
    const wa = enterprise.whatsappIntegration || {};
    if (wa.enabled === false) {
      res.status(200).json({ ok: true, skipped: 'whatsapp_disabled' });
      return;
    }

    const autoReply = normalizeAutoReplyConfig(wa.autoReply);
    const aiAssistant = normalizeAiAssistantConfig(wa.aiAssistant);
    if (!aiAssistant.enabled && !autoReply.enabled) {
      res.status(200).json({ ok: true, skipped: 'attendance_disabled' });
      return;
    }

    const evo = await loadEvolutionConfig();
    if (!evo.baseUrl || !evo.apiKey) {
      res.status(200).json({ ok: true, skipped: 'evolution_not_configured' });
      return;
    }

    const sessionRef = db().doc(`enterprises/${enterpriseId}/whatsappSessions/${inbound.phone}`);
    const sessionSnap = await sessionRef.get();
    const session = sessionSnap.exists ? sessionSnap.data() || {} : {};

    if (session.lastMessageId === inbound.messageId) {
      res.status(200).json({ ok: true, skipped: 'duplicate_message' });
      return;
    }

    const nowMs = Date.now();
    if (session.pausedUntil && Date.parse(session.pausedUntil) > nowMs) {
      await sessionRef.set({ lastMessageId: inbound.messageId, updatedAt: nowIso() }, { merge: true });
      res.status(200).json({ ok: true, skipped: 'human_handoff_active' });
      return;
    }

    const storeContext = await loadStoreContext(enterpriseId);

    // Path A: AI Assistant enabled
    if (aiAssistant.enabled) {
      const handoff = detectHumanHandoff(
        inbound.text,
        aiAssistant.humanHandoffMode,
        Number(session.insistenceCount || 0)
      );

      if (handoff.shouldHandoff) {
        const pausedUntil = new Date(
          nowMs + aiAssistant.handoffPauseMinutes * 60 * 1000
        ).toISOString();
        const handoffMsg = `Claro! Vou chamar um atendente humano da *${storeContext.storeName}* para continuar seu atendimento aqui. Só um instante!`;

        await sendEvolutionText({
          baseUrl: evo.baseUrl,
          apiKey: evo.apiKey,
          instanceName: inbound.instanceName,
          number: inbound.phone,
          text: handoffMsg,
        });

        if (wa.ownerAlertPhone && normalizeBrWhatsappNumber(wa.ownerAlertPhone)) {
          await sendEvolutionText({
            baseUrl: evo.baseUrl,
            apiKey: evo.apiKey,
            instanceName: inbound.instanceName,
            number: wa.ownerAlertPhone,
            text: `🙋 *Atendimento Humano Solicitado*\n\nCliente: ${inbound.pushName || inbound.phone}\nWhatsApp: ${inbound.phone}\nMensagem: "${inbound.text.slice(0, 200)}"\n\nIA pausada por ${aiAssistant.handoffPauseMinutes} min para este contato.`,
          }).catch(() => {});
        }

        await sessionRef.set(
          {
            phone: inbound.phone,
            lastMessageId: inbound.messageId,
            pausedUntil,
            insistenceCount: 0,
            updatedAt: nowIso(),
          },
          { merge: true }
        );

        await writeWhatsappLog(enterpriseId, {
          event: 'aiHandoff',
          recipientPhone: inbound.phone,
          instanceName: inbound.instanceName,
          status: 'sent',
          messagePreview: handoffMsg.slice(0, 180),
        });

        res.status(200).json({ ok: true, mode: 'handoff' });
        return;
      }

      const staleCutoff = nowMs - 4 * 60 * 60 * 1000;
      const prevMessages = Array.isArray(session.messages)
        ? session.messages.filter((m) => m?.at && Date.parse(m.at) >= staleCutoff).slice(-6)
        : [];

      const aiPlatform = await loadAiPlatformConfig();
      let replyText = '';
      try {
        if (isAiProviderConfigured(aiPlatform)) {
          const systemPrompt = buildSystemPrompt(storeContext, aiAssistant);
          const completion = await generateLlmCompletion({
            systemPrompt,
            messages: [...prevMessages, { role: 'user', content: inbound.text }],
            temperature: aiAssistant.tone === 'professional' ? 0.25 : 0.45,
            maxTokens: 320,
            providerOverride: aiPlatform,
          });
          replyText = completion.text;
        } else {
          replyText = buildDeterministicFallbackReply(storeContext, autoReply, inbound.text);
        }
      } catch (llmErr) {
        console.error('whatsappInboundWebhook LLM fallback:', llmErr?.message);
        replyText = buildDeterministicFallbackReply(storeContext, autoReply, inbound.text);
      }

      await sendEvolutionText({
        baseUrl: evo.baseUrl,
        apiKey: evo.apiKey,
        instanceName: inbound.instanceName,
        number: inbound.phone,
        text: replyText,
      });

      const ts = nowIso();
      const nextMessages = [
        ...prevMessages,
        { role: 'user', content: inbound.text.slice(0, 600), at: ts },
        { role: 'assistant', content: replyText.slice(0, 1000), at: ts },
      ].slice(-6);

      await sessionRef.set(
        {
          phone: inbound.phone,
          lastMessageId: inbound.messageId,
          insistenceCount: handoff.nextInsistenceCount,
          messages: nextMessages,
          updatedAt: ts,
        },
        { merge: true }
      );

      await writeWhatsappLog(enterpriseId, {
        event: 'aiReply',
        recipientPhone: inbound.phone,
        instanceName: inbound.instanceName,
        status: 'sent',
        messagePreview: replyText.slice(0, 180),
      });

      res.status(200).json({ ok: true, mode: 'ai' });
      return;
    }

    // Path B: Deterministic Auto-Reply only
    if (autoReply.onlyWhenStoreClosed && storeContext.isOpen) {
      res.status(200).json({ ok: true, skipped: 'store_open' });
      return;
    }

    if (!shouldSendAutoReply(session.lastAutoReplyAt, autoReply.cooldownHours, nowMs)) {
      await sessionRef.set({ lastMessageId: inbound.messageId, updatedAt: nowIso() }, { merge: true });
      res.status(200).json({ ok: true, skipped: 'cooldown' });
      return;
    }

    const autoText = renderAutoReplyMessage(autoReply, storeContext);
    await sendEvolutionText({
      baseUrl: evo.baseUrl,
      apiKey: evo.apiKey,
      instanceName: inbound.instanceName,
      number: inbound.phone,
      text: autoText,
    });

    const ts = nowIso();
    await sessionRef.set(
      {
        phone: inbound.phone,
        lastMessageId: inbound.messageId,
        lastAutoReplyAt: ts,
        updatedAt: ts,
      },
      { merge: true }
    );

    await writeWhatsappLog(enterpriseId, {
      event: 'autoReply',
      recipientPhone: inbound.phone,
      instanceName: inbound.instanceName,
      status: 'sent',
      messagePreview: autoText.slice(0, 180),
    });

    res.status(200).json({ ok: true, mode: 'auto_reply' });
  } catch (err) {
    console.error('handleEvolutionInboundWebhook error:', err);
    res.status(200).json({ ok: false, error: String(err?.message || 'internal_error') });
  }
}

function constantTimeSecretEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb) return false;
  const ba = Buffer.from(sa, 'utf8');
  const bb = Buffer.from(sb, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

async function lookupCustomerContextByPhone(enterpriseId, phone) {
  const cleanPhone = String(phone || '').trim();
  if (!enterpriseId || !cleanPhone) {
    return buildCustomerContextPayload({});
  }

  const [customersSnap, ordersSnap] = await Promise.all([
    db()
      .collection(`enterprises/${enterpriseId}/customers`)
      .where('active', '==', true)
      .limit(500)
      .get(),
    db()
      .collection(`enterprises/${enterpriseId}/onlineOrders`)
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get(),
  ]);

  const matchedCustomer =
    customersSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() || {}) }))
      .find((c) => brPhonesMatch(c.phone || c.whatsapp, cleanPhone)) || null;

  const matchedOrders = ordersSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() || {}) }))
    .filter((o) => brPhonesMatch(o.customerPhoneDigits || o.customerPhone, cleanPhone));

  let matchedSales = [];
  if (matchedOrders.length === 0) {
    try {
      const salesSnap = await db()
        .collection(`enterprises/${enterpriseId}/sales`)
        .orderBy('createdAt', 'desc')
        .limit(60)
        .get();
      matchedSales = salesSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() || {}) }))
        .filter((s) => brPhonesMatch(s.customerPhone, cleanPhone));
    } catch {
      matchedSales = [];
    }
  }

  return buildCustomerContextPayload({
    customer: matchedCustomer,
    orders: matchedOrders,
    sales: matchedSales,
  });
}

async function loadTenantSnapshotByEnterpriseId(enterpriseId) {
  const [entSnap, storeContext] = await Promise.all([
    db().doc(`enterprises/${enterpriseId}`).get(),
    loadStoreContext(enterpriseId, { bypassCache: true }),
  ]);
  if (!entSnap.exists) return null;
  return buildN8nTenantSnapshot({
    enterpriseId,
    enterprise: entSnap.data() || {},
    storeContext,
    nowIso: nowIso(),
  });
}

async function handleWhatsappN8nBridge(req, res) {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'method_not_allowed' });
      return;
    }

    const aiPlatform = await loadAiPlatformConfig();
    const expectedSecret = aiPlatform.n8nSyncSecret;
    const providedSecret = String(req.headers['x-erp-sync-secret'] || '').trim();
    if (!expectedSecret || !constantTimeSecretEqual(providedSecret, expectedSecret)) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = String(body.action || 'getTenantAndCustomer').trim();
    const instanceName = String(body.instanceName || '').trim();
    const phone = String(body.phone || '').trim();
    let enterpriseId = String(body.enterpriseId || '').trim();

    if (!enterpriseId && instanceName) {
      enterpriseId = (await resolveEnterpriseIdByInstance(instanceName)) || '';
    }
    if (!enterpriseId) {
      res.status(404).json({ ok: false, error: 'tenant_not_found' });
      return;
    }

    if (action === 'getTenant') {
      const tenant = await loadTenantSnapshotByEnterpriseId(enterpriseId);
      if (!tenant) {
        res.status(404).json({ ok: false, error: 'tenant_not_found' });
        return;
      }
      res.status(200).json({ ok: true, tenant });
      return;
    }

    if (action === 'lookupCustomer') {
      const customerContext = await lookupCustomerContextByPhone(enterpriseId, phone);
      res.status(200).json({ ok: true, enterpriseId, customerContext });
      return;
    }

    if (action === 'createOrder') {
      const [entSnap, prodSnap] = await Promise.all([
        db().doc(`enterprises/${enterpriseId}`).get(),
        db()
          .collection(`enterprises/${enterpriseId}/products`)
          .where('active', '==', true)
          .limit(200)
          .get(),
      ]);
      if (!entSnap.exists) {
        res.status(404).json({ ok: false, errorCode: 'tenant_not_found', message: 'Loja não encontrada.' });
        return;
      }
      const enterprise = entSnap.data() || {};
      const onlineStore = enterprise.onlineStore || {};
      const hours = evaluateStoreOpenStatus(onlineStore.openingHours);
      if (!hours.isOpen) {
        res.status(200).json({
          ok: false,
          errorCode: 'store_closed',
          message: `A loja está fechada no momento. ${hours.summary}`,
        });
        return;
      }

      const products = prodSnap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
      const built = buildWhatsappOrderDocument({
        enterprise,
        products,
        input: {
          customerName: body.customerName,
          customerPhone: body.phone || body.customerPhone,
          customerAddress: body.customerAddress,
          deliveryType: body.deliveryType,
          paymentMethod: body.paymentMethod,
          items: body.items,
          notes: body.notes,
        },
        timestamp: nowIso(),
      });

      if (!built.ok) {
        res.status(200).json({ ok: false, errorCode: built.errorCode, message: built.message });
        return;
      }

      const orderRef = db().collection(`enterprises/${enterpriseId}/onlineOrders`).doc();
      await orderRef.set(built.docData);

      const slug = String(onlineStore.slug || '').trim();
      const baseStorefront = String(
        aiPlatform.storefrontBaseUrl || process.env.PUBLIC_STOREFRONT_BASE_URL || 'https://app.ds3i.com.br'
      ).replace(/\/+$/, '');
      const trackLink = slug ? `${baseStorefront}/p/${slug}/order/${orderRef.id}` : '';
      const storeName = String(enterprise.tradeName || enterprise.name || 'Loja');
      const modeLabel = built.docData.deliveryType === 'delivery' ? 'Entrega' : 'Retirada no balcão';
      const itemsText = formatOrderItemsText(built.docData.items);

      // Alerta automático para o dono da loja (cliente recebe a confirmação unificada pelo n8n)
      const ownerPhone =
        enterprise.whatsappIntegration?.ownerAlertPhone || onlineStore.whatsapp || '';
      if (ownerPhone) {
        dispatchEnterpriseWhatsappEvent({
          enterpriseId,
          enterprise,
          event: 'storeOwnerNewOrder',
          recipientPhone: ownerPhone,
          orderId: orderRef.id,
          vars: {
            cliente: built.docData.customerName,
            telefone: built.docData.customerPhone,
            codigo: built.docData.code,
            loja: storeName,
            itens: itemsText,
            total: formatCurrencyBrl(built.docData.total),
            modalidade: modeLabel,
            link: trackLink,
          },
        }).catch((err) => {
          console.error('whatsappN8nBridge storeOwnerNewOrder warning:', err?.message || err);
        });
      }

      res.status(200).json({
        ok: true,
        orderId: orderRef.id,
        code: built.docData.code,
        subtotal: built.docData.subtotal,
        deliveryFee: built.docData.deliveryFee,
        total: built.docData.total,
        deliveryType: built.docData.deliveryType,
        paymentMethod: built.docData.paymentMethod,
        customerAddress: built.docData.customerAddress || '',
        estimatedMinutes: Number(onlineStore.estimatedMinutes || 35),
        trackLink,
        items: built.docData.items,
      });
      return;
    }

    // Default: getTenantAndCustomer (used on Redis cache miss to hydrate both in one round-trip)
    const [tenant, customerContext] = await Promise.all([
      loadTenantSnapshotByEnterpriseId(enterpriseId),
      phone ? lookupCustomerContextByPhone(enterpriseId, phone) : Promise.resolve(buildCustomerContextPayload({})),
    ]);
    if (!tenant) {
      res.status(404).json({ ok: false, error: 'tenant_not_found' });
      return;
    }
    res.status(200).json({ ok: true, tenant, customerContext });
  } catch (err) {
    console.error('handleWhatsappN8nBridge error:', err);
    res.status(500).json({ ok: false, error: String(err?.message || 'internal_error') });
  }
}

module.exports = {
  handlers,
  DEFAULT_WHATSAPP_TEMPLATES,
  DEFAULT_WHATSAPP_EVENTS,
  formatCurrencyBrl,
  formatOrderItemsText,
  hasActiveUltraWhatsapp,
  dispatchEnterpriseWhatsappEvent,
  sendDirectWhatsappTextForEnterprise,
  handleEvolutionInboundWebhook,
  handleWhatsappN8nBridge,
};
