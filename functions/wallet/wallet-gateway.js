const { onRequest, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');

const { normalizeBrPhoneDigits } = require('../mcp/mcp-auth-otp');
const discovery = require('../ai-discovery/discovery-service');
const walletSecrets = require('./wallet-secrets');
const {
  verifySignedQrPayload,
  earnLoyaltyForOrder,
  redeemLoyaltyReward,
  ensureOrBackfillLoyaltyCard,
  addManualLoyaltyStamp,
} = require('./loyalty-ledger');
const {
  createAppleDownloadToken,
  ensureAppleCardAuthToken,
} = require('./apple-wallet-provider');
const { handleAppleWalletRoute } = require('./passkit-webservice');
const {
  buildGoogleLoyaltyClassPayload,
  buildGoogleLoyaltyObjectPayload,
  signGoogleSaveJwt,
  upsertGoogleLoyaltyClass,
} = require('./google-wallet-provider');
const { syncCustomerWalletPasses } = require('./wallet-provider');
const { resolveStorefrontBaseUrl } = require('./storefront-url');
const { sendWalletCampaign: runSendWalletCampaign } = require('./wallet-campaigns');

// ----------------------------------------------------------------------
// Consolidated Wallet Gateway:
// 1. Single HTTP container (`walletGatewayHttp`) for Apple PassKit Web
//    Service + Safari `.pkpass` direct download + `/health`.
// 2. Authenticated `erpActions` handlers for Vitrine, PDV, ERP & Platform.
// ----------------------------------------------------------------------

const DEFAULT_OPERATOR_PERMISSIONS = ['pos', 'customers', 'cash_close', 'batches_read'];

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

function resolvePublicBaseUrl(req) {
  return discovery.resolvePublicBaseUrl(req);
}

function sanitizeCardForClient(card) {
  if (!card || typeof card !== 'object') return null;
  const copy = { ...card };
  delete copy.appleAuthTokenEnc;
  delete copy.appleAuthTokenHash;
  return copy;
}

function requireAuthenticatedPhone(request) {
  if (!request?.auth) {
    throw new HttpsError('unauthenticated', 'Autenticação por telefone é obrigatória.');
  }
  const rawPhone = request.auth.token?.phone_number || '';
  const phoneDigits = normalizeBrPhoneDigits(rawPhone);
  if (!phoneDigits || phoneDigits.length < 10) {
    throw new HttpsError(
      'permission-denied',
      'É necessário estar autenticado com número de telefone verificado.'
    );
  }
  return phoneDigits;
}

async function assertEnterprisePermission(firestore, request, enterpriseId, allowedPerms = []) {
  if (!request?.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required');
  }
  const cleanEnterprise = String(enterpriseId || '').trim();
  if (!cleanEnterprise) {
    throw new HttpsError('invalid-argument', 'enterpriseId is required');
  }

  if (request.auth.token?.platformAdmin === true) {
    return;
  }

  if (request.auth.token?.enterpriseId !== cleanEnterprise) {
    throw new HttpsError('permission-denied', 'Enterprise membership required');
  }

  const role = String(request.auth.token?.role || '');
  if (role === 'admin' || role === 'gestor') {
    return;
  }

  if (role !== 'operador') {
    throw new HttpsError('permission-denied', 'Valid tenant role required');
  }

  const memberSnap = await firestore
    .doc(`enterprises/${cleanEnterprise}/members/${request.auth.uid}`)
    .get();
  const member = memberSnap?.exists ? memberSnap.data() || {} : {};
  if (member.active === false) {
    throw new HttpsError('permission-denied', 'Inactive member');
  }

  const memberPerms =
    Array.isArray(member.permissions) && member.permissions.length > 0
      ? member.permissions
      : DEFAULT_OPERATOR_PERMISSIONS;

  const hasAny =
    allowedPerms.length === 0 || allowedPerms.some((perm) => memberPerms.includes(perm));
  if (!hasAny) {
    throw new HttpsError('permission-denied', 'Permissão insuficiente para esta operação.');
  }
}

async function resolveStoreBySlug(firestore, rawSlug) {
  const slug = String(rawSlug || '').trim().toLowerCase();
  if (!slug) {
    throw new HttpsError('invalid-argument', 'slug é obrigatório.');
  }

  const indexSnap = await firestore.doc(`publicStoreIndex/${slug}`).get();
  if (!indexSnap || !indexSnap.exists) {
    throw new HttpsError('not-found', 'Loja não encontrada.');
  }
  const indexData = indexSnap.data() || {};
  const enterpriseId = String(indexData.enterpriseId || '').trim();
  if (!enterpriseId) {
    throw new HttpsError('not-found', 'Loja não encontrada.');
  }

  const entSnap = await firestore.doc(`enterprises/${enterpriseId}`).get();
  if (!entSnap || !entSnap.exists) {
    throw new HttpsError('not-found', 'Empresa não encontrada.');
  }

  const enterprise = { id: enterpriseId, ...(entSnap.data() || {}) };
  const store =
    enterprise.onlineStore && typeof enterprise.onlineStore === 'object'
      ? enterprise.onlineStore
      : {};
  const loyaltyConfig =
    store.loyalty && typeof store.loyalty === 'object' ? store.loyalty : {};
  const storeName = String(
    store.storeName || enterprise.tradeName || enterprise.name || ''
  ).trim();

  return { enterpriseId, enterprise, store, loyaltyConfig, storeName };
}

async function loadEnterpriseContext(firestore, enterpriseId) {
  const entSnap = await firestore.doc(`enterprises/${enterpriseId}`).get();
  if (!entSnap || !entSnap.exists) {
    throw new HttpsError('not-found', `Empresa ${enterpriseId} não encontrada.`);
  }
  const enterprise = { id: enterpriseId, ...(entSnap.data() || {}) };
  const store =
    enterprise.onlineStore && typeof enterprise.onlineStore === 'object'
      ? enterprise.onlineStore
      : {};
  const loyaltyConfig =
    store.loyalty && typeof store.loyalty === 'object' ? store.loyalty : {};
  const storeName = String(
    store.storeName || enterprise.tradeName || enterprise.name || ''
  ).trim();

  return { enterprise, store, loyaltyConfig, storeName };
}

// ----------------------------------------------------------------------
// HTTP Container (`walletGatewayHttp`)
// ----------------------------------------------------------------------

function normalizeWalletGatewayPath(rawPath) {
  const path = `/${String(rawPath || '')}`
    .replace(/\/{2,}/g, '/')
    .replace(/^\/walletGatewayHttp(?=\/|$)/, '')
    .replace(/\/+$/, '');
  return path || '/';
}

async function handleWalletGatewayRequest(req, res) {
  const normalizedPath = normalizeWalletGatewayPath(req.path);
  const subPath = normalizedPath.replace(/^\/wallet(?=\/|$)/, '') || '/';

  if (req.method === 'GET' && subPath === '/health') {
    res.status(200).json({ ok: true, service: 'wallet-gateway' });
    return;
  }

  try {
    const handled = await handleAppleWalletRoute(req, res, subPath, {
      db: db(),
      baseUrl: resolvePublicBaseUrl(req),
    });
    if (!handled) {
      res.status(404).json({ error: 'not_found' });
    }
  } catch (err) {
    console.error('walletGatewayHttp error:', normalizedPath, err?.message || err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'internal_error' });
    }
  }
}

const walletGatewayHttp = onRequest(
  { maxInstances: 2, memory: '256MiB', concurrency: 80, timeoutSeconds: 60, cors: true },
  handleWalletGatewayRequest
);

// ----------------------------------------------------------------------
// `erpActions` Handlers
// ----------------------------------------------------------------------

async function getCustomerLoyaltyCard(request) {
  const phoneDigits = requireAuthenticatedPhone(request);
  const firestore = db();
  const { enterpriseId, loyaltyConfig, storeName } = await resolveStoreBySlug(
    firestore,
    request.data?.slug
  );

  const secrets = await walletSecrets.loadPlatformWalletSecrets(firestore);
  const customerName = String(request.data?.customerName || request.auth.token?.name || '').trim();

  const card = await ensureOrBackfillLoyaltyCard({
    db: firestore,
    enterpriseId,
    phoneDigits,
    customerName,
    loyaltyConfig,
    storeName,
    hmacSecret: secrets.qrHmacSecret,
    issuerId: secrets.google?.issuerId || '',
  });

  return {
    card: sanitizeCardForClient(card),
    loyaltyConfig,
    walletStatus: {
      appleEnabled: Boolean(secrets.apple?.enabled),
      googleEnabled: Boolean(secrets.google?.enabled),
    },
  };
}

async function buildAndIssueWalletPass(input) {
  const {
    firestore,
    enterpriseId,
    enterprise,
    store,
    loyaltyConfig,
    storeName,
    phoneDigits,
    customerName,
    platform,
    secrets,
    baseUrl,
    storefrontBaseUrl = baseUrl,
  } = input;

  if (loyaltyConfig?.enabled !== true || loyaltyConfig?.walletPassEnabled === false) {
    throw new HttpsError(
      'failed-precondition',
      'Cartão fidelidade na carteira não está ativo nesta loja.'
    );
  }

  const card = await ensureOrBackfillLoyaltyCard({
    db: firestore,
    enterpriseId,
    phoneDigits,
    customerName,
    loyaltyConfig,
    storeName,
    hmacSecret: secrets.qrHmacSecret,
    issuerId: secrets.google?.issuerId || '',
  });

  if (platform === 'apple') {
    if (!secrets.apple?.enabled) {
      throw new HttpsError('failed-precondition', 'Apple Wallet não está configurado na plataforma.');
    }

    await ensureAppleCardAuthToken({
      db: firestore,
      enterpriseId,
      phoneDigits,
      hmacSecret: secrets.qrHmacSecret,
    });

    const token = createAppleDownloadToken({
      enterpriseId,
      phoneDigits,
      hmacSecret: secrets.qrHmacSecret,
    });

    return {
      platform: 'apple',
      downloadUrl: `${baseUrl}/wallet/passes/apple/${encodeURIComponent(token)}.pkpass`,
      expiresInSeconds: 120,
      card,
    };
  }

  // Google Wallet
  if (
    !secrets.google?.enabled ||
    !secrets.google?.issuerId ||
    !secrets.google?.serviceAccountEmail ||
    !secrets.google?.serviceAccountPrivateKeyPem
  ) {
    throw new HttpsError('failed-precondition', 'Google Wallet não está configurado na plataforma.');
  }

  const classPayload = buildGoogleLoyaltyClassPayload({
    issuerId: secrets.google.issuerId,
    enterpriseId,
    store,
    enterprise,
    loyaltyConfig,
    baseUrl: storefrontBaseUrl,
  });

  const objectPayload = buildGoogleLoyaltyObjectPayload({
    issuerId: secrets.google.issuerId,
    enterpriseId,
    card,
    loyaltyConfig,
    qrPayload: card.qrPayload,
  });

  // Best-effort upsert of LoyaltyClass before returning Save URL
  try {
    await upsertGoogleLoyaltyClass({
      googleConfig: secrets.google,
      classPayload,
    });
  } catch (err) {
    console.warn('buildAndIssueWalletPass: Google class upsert skipped:', err?.message || err);
  }

  const { saveUrl } = signGoogleSaveJwt({
    serviceAccountEmail: secrets.google.serviceAccountEmail,
    privateKeyPem: secrets.google.serviceAccountPrivateKeyPem,
    loyaltyClasses: [classPayload],
    loyaltyObjects: [objectPayload],
    origins: storefrontBaseUrl ? [storefrontBaseUrl] : [],
  });

  const nowIso = new Date().toISOString();
  await firestore.doc(`enterprises/${enterpriseId}/loyaltyCards/${phoneDigits}`).set(
    {
      googleObjectId: objectPayload.id,
      googleWalletIssuedAt: card.googleWalletIssuedAt || nowIso,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  return {
    platform: 'google',
    saveUrl,
    card,
  };
}

async function issueCustomerWalletPass(request) {
  const phoneDigits = requireAuthenticatedPhone(request);
  const platform = String(request.data?.platform || '').trim().toLowerCase();
  if (platform !== 'apple' && platform !== 'google') {
    throw new HttpsError('invalid-argument', 'platform deve ser "apple" ou "google".');
  }

  const firestore = db();
  const { enterpriseId, enterprise, store, loyaltyConfig, storeName } = await resolveStoreBySlug(
    firestore,
    request.data?.slug
  );

  const secrets = await walletSecrets.loadPlatformWalletSecrets(firestore);
  const baseUrl = resolvePublicBaseUrl(request.rawRequest);
  const storefrontBaseUrl = resolveStorefrontBaseUrl(request.rawRequest);
  const customerName = String(request.data?.customerName || request.auth.token?.name || '').trim();

  return buildAndIssueWalletPass({
    firestore,
    enterpriseId,
    enterprise,
    store,
    loyaltyConfig,
    storeName,
    phoneDigits,
    customerName,
    platform,
    secrets,
    baseUrl,
    storefrontBaseUrl,
  });
}

async function issueCustomerWalletPassForEnterprise(request) {
  const firestore = db();
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const rawPhone = String(request.data?.phoneDigits || '').trim();
  const customerName = String(request.data?.customerName || '').trim();
  const platform = String(request.data?.platform || '').trim().toLowerCase();
  if (platform !== 'apple' && platform !== 'google') {
    throw new HttpsError('invalid-argument', 'platform deve ser "apple" ou "google".');
  }
  if (!rawPhone) {
    throw new HttpsError('invalid-argument', 'phoneDigits é obrigatório.');
  }

  await assertEnterprisePermission(firestore, request, enterpriseId, ['customers']);

  const phoneDigits = normalizeBrPhoneDigits(rawPhone);
  if (!phoneDigits || phoneDigits.length < 10) {
    throw new HttpsError(
      'invalid-argument',
      'Informe um número de telefone válido para o cliente.'
    );
  }

  const { enterprise, store, loyaltyConfig, storeName } = await loadEnterpriseContext(
    firestore,
    enterpriseId
  );
  const secrets = await walletSecrets.loadPlatformWalletSecrets(firestore);
  const baseUrl = resolvePublicBaseUrl(request.rawRequest);
  const storefrontBaseUrl = resolveStorefrontBaseUrl(request.rawRequest);

  return buildAndIssueWalletPass({
    firestore,
    enterpriseId,
    enterprise,
    store,
    loyaltyConfig,
    storeName,
    phoneDigits,
    customerName,
    platform,
    secrets,
    baseUrl,
    storefrontBaseUrl,
  });
}

async function lookupLoyaltyCard(request) {
  const firestore = db();
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const query = String(request.data?.query || '').trim();

  await assertEnterprisePermission(firestore, request, enterpriseId, ['pos', 'customers']);

  if (!query) {
    throw new HttpsError('invalid-argument', 'query é obrigatório.');
  }

  const { loyaltyConfig } = await loadEnterpriseContext(firestore, enterpriseId);
  const secrets = await walletSecrets.loadPlatformWalletSecrets(firestore);

  let card = null;

  if (query.startsWith('FID1:')) {
    const parsed = verifySignedQrPayload(query, secrets.qrHmacSecret);
    if (!parsed.ok) {
      return { found: false, card: null, loyaltyConfig, reason: parsed.reason };
    }
    if (parsed.enterpriseId !== enterpriseId) {
      throw new HttpsError(
        'permission-denied',
        'QR Code pertence a outra loja e não pode ser usado aqui.'
      );
    }
    const snap = await firestore
      .doc(`enterprises/${enterpriseId}/loyaltyCards/${parsed.phoneDigits}`)
      .get();
    card = snap?.exists ? snap.data() || null : null;
  } else if (/^FID-/i.test(query)) {
    const snap = await firestore
      .collection(`enterprises/${enterpriseId}/loyaltyCards`)
      .where('cardCode', '==', query.toUpperCase())
      .limit(1)
      .get();
    card = snap && !snap.empty ? snap.docs[0].data() || null : null;
  } else {
    const phoneDigits = normalizeBrPhoneDigits(query);
    if (phoneDigits && phoneDigits.length >= 10) {
      const snap = await firestore
        .doc(`enterprises/${enterpriseId}/loyaltyCards/${phoneDigits}`)
        .get();
      card = snap?.exists ? snap.data() || null : null;
    }
  }

  return {
    found: Boolean(card),
    card: sanitizeCardForClient(card),
    loyaltyConfig,
  };
}

async function recordPosLoyaltyTransaction(request) {
  const firestore = db();
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const rawPhone = String(request.data?.phoneDigits || '').trim();
  const customerName = String(request.data?.customerName || '').trim();
  const saleId = String(request.data?.saleId || '').trim();
  const saleTotal = Math.max(0, Number(request.data?.saleTotal) || 0);
  const redeemReward = request.data?.redeemReward === true;

  await assertEnterprisePermission(firestore, request, enterpriseId, ['pos']);

  const phoneDigits = normalizeBrPhoneDigits(rawPhone);
  if (!phoneDigits || !saleId) {
    throw new HttpsError('invalid-argument', 'phoneDigits e saleId são obrigatórios.');
  }

  const { enterprise, loyaltyConfig, storeName } = await loadEnterpriseContext(
    firestore,
    enterpriseId
  );
  const secrets = await walletSecrets.loadPlatformWalletSecrets(firestore);
  const actorUid = request.auth.uid;

  let redeemed = null;
  if (redeemReward) {
    redeemed = await redeemLoyaltyReward({
      db: firestore,
      enterpriseId,
      phoneDigits,
      sourceType: 'pos_sale',
      sourceId: saleId,
      loyaltyConfig,
      storeName,
      actorUid,
    });
    if (!redeemed.ok) {
      throw new HttpsError(
        'failed-precondition',
        'Cliente não possui recompensa disponível para resgate.'
      );
    }
  }

  const earned = await earnLoyaltyForOrder({
    db: firestore,
    enterpriseId,
    phoneDigits,
    customerName,
    sourceType: 'pos_sale',
    sourceId: saleId,
    orderTotal: saleTotal,
    loyaltyConfig,
    storeName,
    hmacSecret: secrets.qrHmacSecret,
    issuerId: secrets.google?.issuerId || '',
    actorUid,
  });

  const latestCard = earned?.card || redeemed?.card || null;
  const alertMessage = earned?.alertMessage || redeemed?.alertMessage || '';

  if (latestCard) {
    const baseUrl = resolvePublicBaseUrl(request.rawRequest);
    void syncCustomerWalletPasses({
      db: firestore,
      enterpriseId,
      phoneDigits,
      card: latestCard,
      enterprise,
      alertHeader: storeName,
      alertMessage,
      baseUrl,
    }).catch((err) => {
      console.warn('recordPosLoyaltyTransaction wallet sync failed:', err?.message || err);
    });
  }

  return {
    ok: true,
    redeemed: redeemed ? { ...redeemed, card: sanitizeCardForClient(redeemed.card) } : null,
    earned: earned ? { ...earned, card: sanitizeCardForClient(earned.card) } : null,
    card: sanitizeCardForClient(latestCard),
  };
}

async function addLoyaltyStamp(request) {
  const firestore = db();
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const rawPhone = String(request.data?.phoneDigits || '').trim();
  const customerName = String(request.data?.customerName || '').trim();

  await assertEnterprisePermission(firestore, request, enterpriseId, ['customers', 'pos']);

  const phoneDigits = normalizeBrPhoneDigits(rawPhone);
  if (!phoneDigits) {
    throw new HttpsError('invalid-argument', 'phoneDigits é obrigatório.');
  }

  const { enterprise, loyaltyConfig, storeName } = await loadEnterpriseContext(
    firestore,
    enterpriseId
  );
  const secrets = await walletSecrets.loadPlatformWalletSecrets(firestore);
  const actorUid = request.auth.uid;

  const result = await addManualLoyaltyStamp({
    db: firestore,
    enterpriseId,
    phoneDigits,
    customerName,
    loyaltyConfig,
    storeName,
    hmacSecret: secrets.qrHmacSecret,
    issuerId: secrets.google?.issuerId || '',
    actorUid,
  });

  if (!result.ok) {
    throw new HttpsError('invalid-argument', result.reason || 'Não foi possível adicionar o selo.');
  }

  const baseUrl = resolvePublicBaseUrl(request.rawRequest);
  const latestCard = sanitizeCardForClient(result.card);
  void syncCustomerWalletPasses({
    db: firestore,
    enterpriseId,
    phoneDigits,
    card: result.card,
    enterprise,
    alertHeader: storeName,
    alertMessage: result.alertMessage,
    baseUrl,
  }).catch((err) => {
    console.warn('addLoyaltyStamp wallet sync failed:', err?.message || err);
  });

  return {
    ok: true,
    card: latestCard,
    alertMessage: result.alertMessage,
  };
}

function assertCampaignSenderRole(request, enterpriseId) {
  if (!request?.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required');
  }
  const cleanEnterprise = String(enterpriseId || '').trim();
  if (!cleanEnterprise) {
    throw new HttpsError('invalid-argument', 'enterpriseId is required');
  }
  const token = request.auth.token || {};
  if (token.platformAdmin === true) {
    return;
  }
  const role = String(token.role || '');
  if (token.enterpriseId === cleanEnterprise && (role === 'admin' || role === 'gestor')) {
    return;
  }
  throw new HttpsError(
    'permission-denied',
    'Apenas administradores ou gestores podem enviar campanhas push.'
  );
}

async function sendWalletCampaign(request) {
  const firestore = db();
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const title = String(request.data?.title || '').trim();
  const message = String(request.data?.message || '').trim();
  const targetAudience = String(request.data?.targetAudience || '').trim();

  assertCampaignSenderRole(request, enterpriseId);

  let res;
  try {
    res = await runSendWalletCampaign({
      db: firestore,
      enterpriseId,
      title,
      message,
      targetAudience,
      actorUid: request.auth.uid,
      baseUrl: resolvePublicBaseUrl(request.rawRequest),
    });
  } catch (err) {
    throw new HttpsError('invalid-argument', err?.message || 'Parâmetros inválidos para campanha.');
  }

  if (!res.ok && res.reason === 'campaign_rate_limited') {
    throw new HttpsError(
      'resource-exhausted',
      'Limite de 1 campanha a cada 24 horas atingido para esta loja.',
      { nextAllowedAtIso: res.nextAllowedAtIso }
    );
  }

  return res;
}

const handlers = {
  getCustomerLoyaltyCard,
  issueCustomerWalletPass,
  issueCustomerWalletPassForEnterprise,
  lookupLoyaltyCard,
  recordPosLoyaltyTransaction,
  addLoyaltyStamp,
  sendWalletCampaign,
  ...walletSecrets.handlers,
};

module.exports = {
  walletGatewayHttp,
  normalizeWalletGatewayPath,
  handleWalletGatewayRequest,
  assertCampaignSenderRole,
  handlers,
};
