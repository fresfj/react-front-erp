const crypto = require('node:crypto');

// ----------------------------------------------------------------------
// Google Wallet Provider: LoyaltyClass / LoyaltyObject payloads,
// RS256 savetowallet JWT, OAuth2 token exchange, REST upsert & addMessage.
// ----------------------------------------------------------------------

const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_WALLET_SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';
const GOOGLE_WALLET_API_BASE = 'https://walletobjects.googleapis.com/walletobjects/v1';
const DEFAULT_WALLET_CARD_COLOR = '#00A76F';
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const _accessTokenCache = new Map();

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

function sanitizeGoogleIdPart(value) {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_');
}

function buildGoogleClassId(issuerId, enterpriseId) {
  const cleanIssuer = String(issuerId || '').trim();
  const safeId = sanitizeGoogleIdPart(enterpriseId);
  return `${cleanIssuer}.loyalty_${safeId}`;
}

function buildGoogleObjectId(issuerId, enterpriseId, phoneDigits) {
  const cleanIssuer = String(issuerId || '').trim();
  const safeEnterpriseId = sanitizeGoogleIdPart(enterpriseId);
  const cleanPhone = String(phoneDigits || '').replace(/\D/g, '');
  return `${cleanIssuer}.${safeEnterpriseId}_${cleanPhone}`;
}

function isValidHttpsUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function signRs256Jwt(claims, privateKeyPem) {
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${headerB64}.${payloadB64}`;

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(privateKeyPem);
  const sigB64 = base64UrlEncode(signature);

  return `${signingInput}.${sigB64}`;
}

function buildGoogleLoyaltyClassPayload({
  issuerId,
  enterpriseId,
  store = {},
  enterprise = {},
  loyaltyConfig = {},
  baseUrl = '',
}) {
  const storeName = String(
    store?.storeName || enterprise?.tradeName || enterprise?.name || 'Loja'
  ).trim();
  const programName = `Fidelidade ${storeName}`;
  const rawColor = String(loyaltyConfig?.walletCardColor || '').trim();
  const hexBackgroundColor = HEX_COLOR_RE.test(rawColor) ? rawColor : DEFAULT_WALLET_CARD_COLOR;

  const payload = {
    id: buildGoogleClassId(issuerId, enterpriseId),
    issuerName: storeName,
    programName,
    reviewStatus: 'UNDER_REVIEW',
    hexBackgroundColor,
    localizedIssuerName: {
      defaultValue: {
        language: 'pt-BR',
        value: storeName,
      },
    },
    localizedProgramName: {
      defaultValue: {
        language: 'pt-BR',
        value: programName,
      },
    },
  };

  if (isValidHttpsUrl(store?.logoUrl)) {
    payload.programLogo = {
      sourceUri: { uri: store.logoUrl.trim() },
      contentDescription: {
        defaultValue: {
          language: 'pt-BR',
          value: storeName,
        },
      },
    };
  }

  const originLat = store?.deliveryArea?.originLat;
  const originLng = store?.deliveryArea?.originLng;
  if (
    typeof originLat === 'number' &&
    Number.isFinite(originLat) &&
    typeof originLng === 'number' &&
    Number.isFinite(originLng)
  ) {
    payload.locations = [{ latitude: originLat, longitude: originLng }];
  }

  const cleanBaseUrl = String(baseUrl || '').trim().replace(/\/+$/, '');
  const slug = String(store?.slug || '').trim();
  if (cleanBaseUrl && slug) {
    payload.linksModuleData = {
      uris: [
        {
          uri: `${cleanBaseUrl}/p/${encodeURIComponent(slug)}?utm_source=google_wallet`,
          description: 'Fazer pedido online',
          id: 'storefront_link',
        },
      ],
    };
  }

  return payload;
}

function buildRulesSummary(loyaltyConfig = {}) {
  const stampsGoal = Math.max(1, Math.floor(Number(loyaltyConfig?.stampsGoal) || 10));
  const minOrder = Number(loyaltyConfig?.minOrderValue) || 0;
  const rewardDesc = String(loyaltyConfig?.rewardDescription || '').trim();
  const parts = [`Complete ${stampsGoal} selos`];
  if (rewardDesc) {
    parts.push(`para ganhar: ${rewardDesc}`);
  } else {
    parts.push('para ganhar uma recompensa');
  }
  if (minOrder > 0) {
    parts.push(`(pedido mínimo R$ ${minOrder.toFixed(2).replace('.', ',')})`);
  }
  return `${parts.join(' ')}.`;
}

function buildGoogleLoyaltyObjectPayload({
  issuerId,
  enterpriseId,
  card = {},
  loyaltyConfig = {},
  qrPayload = '',
}) {
  const stampsGoal = Math.max(1, Math.floor(Number(loyaltyConfig?.stampsGoal) || 10));
  const stampsCount = Math.max(0, Math.floor(Number(card?.stampsCount) || 0));
  const pointsBalance = Math.max(0, Math.floor(Number(card?.pointsBalance) || 0));
  const rewardsAvailable = Math.max(0, Math.floor(Number(card?.rewardsAvailable) || 0));
  const cardCode = String(card?.cardCode || '').trim();
  const accountName = String(card?.customerName || '').trim() || 'Cliente';
  const resolvedQr = String(qrPayload || card?.qrPayload || cardCode).trim();

  const secondaryLoyaltyPoints =
    rewardsAvailable > 0
      ? {
          label: 'Recompensas',
          balance: { string: `${rewardsAvailable} disponível(is)` },
        }
      : {
          label: 'Pontos',
          balance: { int: pointsBalance },
        };

  const textModulesData = [
    {
      id: 'loyalty_rules',
      header: 'Regras do programa',
      body: buildRulesSummary(loyaltyConfig),
    },
  ];

  const lastMessage = String(card?.lastMessage || '').trim();
  if (lastMessage) {
    textModulesData.push({
      id: 'last_message',
      header: 'Última atualização',
      body: lastMessage,
    });
  }

  return {
    id: buildGoogleObjectId(issuerId, enterpriseId, card?.phoneDigits),
    classId: buildGoogleClassId(issuerId, enterpriseId),
    state: 'ACTIVE',
    accountId: cardCode,
    accountName,
    loyaltyPoints: {
      label: 'Selos',
      balance: { string: `${stampsCount}/${stampsGoal}` },
    },
    secondaryLoyaltyPoints,
    barcode: {
      type: 'QR_CODE',
      value: resolvedQr,
      alternateText: cardCode,
    },
    textModulesData,
  };
}

function signGoogleSaveJwt({
  serviceAccountEmail,
  privateKeyPem,
  loyaltyObjects = [],
  loyaltyClasses = [],
  origins = [],
}) {
  const email = String(serviceAccountEmail || '').trim();
  if (!email || !privateKeyPem) {
    throw new Error('serviceAccountEmail and privateKeyPem are required');
  }

  const payload = {};
  if (Array.isArray(loyaltyClasses) && loyaltyClasses.length > 0) {
    payload.loyaltyClasses = loyaltyClasses;
  }
  if (Array.isArray(loyaltyObjects) && loyaltyObjects.length > 0) {
    payload.loyaltyObjects = loyaltyObjects;
  }

  const claims = {
    iss: email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: Array.isArray(origins) ? origins.filter(Boolean) : [],
    payload,
  };

  const jwt = signRs256Jwt(claims, privateKeyPem);
  return {
    jwt,
    saveUrl: `https://pay.google.com/gp/v/save/${jwt}`,
  };
}

async function getGoogleWalletAccessToken({
  serviceAccountEmail,
  privateKeyPem,
  fetchFn = fetch,
}) {
  const email = String(serviceAccountEmail || '').trim();
  if (!email || !privateKeyPem) {
    throw new Error('serviceAccountEmail and privateKeyPem are required');
  }

  const nowMs = Date.now();
  const cached = _accessTokenCache.get(email);
  if (cached && cached.expiresAtMs - 60_000 > nowMs) {
    return cached.accessToken;
  }

  const iat = Math.floor(nowMs / 1000);
  const assertion = signRs256Jwt(
    {
      iss: email,
      scope: GOOGLE_WALLET_SCOPE,
      aud: GOOGLE_OAUTH_TOKEN_URL,
      iat,
      exp: iat + 3600,
    },
    privateKeyPem
  );

  const formBody = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  }).toString();

  const res = await fetchFn(GOOGLE_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody,
  });

  if (!res.ok) {
    const errText = typeof res.text === 'function' ? await res.text() : '';
    throw new Error(`Google OAuth2 token exchange failed (${res.status}): ${errText}`);
  }

  const json = await res.json();
  const accessToken = String(json?.access_token || '').trim();
  if (!accessToken) {
    throw new Error('Google OAuth2 response missing access_token');
  }

  const expiresInSec = Math.max(60, Number(json?.expires_in) || 3600);
  _accessTokenCache.set(email, {
    accessToken,
    expiresAtMs: nowMs + expiresInSec * 1000,
  });

  return accessToken;
}

async function upsertGoogleLoyaltyClass({ googleConfig = {}, classPayload, fetchFn = fetch }) {
  const accessToken = await getGoogleWalletAccessToken({
    serviceAccountEmail: googleConfig.serviceAccountEmail,
    privateKeyPem: googleConfig.serviceAccountPrivateKeyPem,
    fetchFn,
  });

  const encodedId = encodeURIComponent(classPayload.id);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  const getRes = await fetchFn(`${GOOGLE_WALLET_API_BASE}/loyaltyClass/${encodedId}`, {
    method: 'GET',
    headers,
  });

  if (getRes.status === 404) {
    const postRes = await fetchFn(`${GOOGLE_WALLET_API_BASE}/loyaltyClass`, {
      method: 'POST',
      headers,
      body: JSON.stringify(classPayload),
    });
    const data = typeof postRes.json === 'function' ? await postRes.json().catch(() => null) : null;
    return { ok: postRes.ok, action: 'created', status: postRes.status, data };
  }

  if (getRes.ok) {
    const putRes = await fetchFn(`${GOOGLE_WALLET_API_BASE}/loyaltyClass/${encodedId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(classPayload),
    });
    const data = typeof putRes.json === 'function' ? await putRes.json().catch(() => null) : null;
    return { ok: putRes.ok, action: 'updated', status: putRes.status, data };
  }

  const errText = typeof getRes.text === 'function' ? await getRes.text().catch(() => '') : '';
  return { ok: false, action: 'error', status: getRes.status, error: errText };
}

async function upsertGoogleLoyaltyObject({ googleConfig = {}, objectPayload, fetchFn = fetch }) {
  const accessToken = await getGoogleWalletAccessToken({
    serviceAccountEmail: googleConfig.serviceAccountEmail,
    privateKeyPem: googleConfig.serviceAccountPrivateKeyPem,
    fetchFn,
  });

  const encodedId = encodeURIComponent(objectPayload.id);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  const getRes = await fetchFn(`${GOOGLE_WALLET_API_BASE}/loyaltyObject/${encodedId}`, {
    method: 'GET',
    headers,
  });

  if (getRes.status === 404) {
    const postRes = await fetchFn(`${GOOGLE_WALLET_API_BASE}/loyaltyObject`, {
      method: 'POST',
      headers,
      body: JSON.stringify(objectPayload),
    });
    const data = typeof postRes.json === 'function' ? await postRes.json().catch(() => null) : null;
    return { ok: postRes.ok, action: 'created', status: postRes.status, data };
  }

  if (getRes.ok) {
    const patchRes = await fetchFn(`${GOOGLE_WALLET_API_BASE}/loyaltyObject/${encodedId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(objectPayload),
    });
    const data = typeof patchRes.json === 'function' ? await patchRes.json().catch(() => null) : null;
    return { ok: patchRes.ok, action: 'updated', status: patchRes.status, data };
  }

  const errText = typeof getRes.text === 'function' ? await getRes.text().catch(() => '') : '';
  return { ok: false, action: 'error', status: getRes.status, error: errText };
}

async function sendGoogleWalletMessage({
  googleConfig = {},
  objectId,
  header,
  body,
  fetchFn = fetch,
}) {
  const accessToken = await getGoogleWalletAccessToken({
    serviceAccountEmail: googleConfig.serviceAccountEmail,
    privateKeyPem: googleConfig.serviceAccountPrivateKeyPem,
    fetchFn,
  });

  const encodedId = encodeURIComponent(String(objectId || '').trim());
  const url = `${GOOGLE_WALLET_API_BASE}/loyaltyObject/${encodedId}/addMessage`;

  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        header: String(header || '').trim(),
        body: String(body || '').trim(),
        messageType: 'TEXT_AND_NOTIFY',
      },
    }),
  });

  const data = typeof res.json === 'function' ? await res.json().catch(() => null) : null;
  return { ok: res.ok, status: res.status, data };
}

module.exports = {
  base64UrlEncode,
  buildGoogleClassId,
  buildGoogleObjectId,
  buildGoogleLoyaltyClassPayload,
  buildGoogleLoyaltyObjectPayload,
  signGoogleSaveJwt,
  getGoogleWalletAccessToken,
  upsertGoogleLoyaltyClass,
  upsertGoogleLoyaltyObject,
  sendGoogleWalletMessage,
};
