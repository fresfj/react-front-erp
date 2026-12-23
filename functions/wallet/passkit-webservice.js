const crypto = require('node:crypto');
const { getFirestore } = require('firebase-admin/firestore');

const { loadPlatformWalletSecrets } = require('./wallet-secrets');
const { buildSignedPkpassBuffer, fetchPngOrFallback } = require('./apple-pass-builder');
const {
  verifyAppleDownloadToken,
  readAppleCardAuthToken,
  ensureAppleCardAuthToken,
} = require('./apple-wallet-provider');
const { ensureOrBackfillLoyaltyCard } = require('./loyalty-ledger');

// ----------------------------------------------------------------------
// Apple PassKit Web Service (5 Official Endpoints) + Direct Safari .pkpass
// ----------------------------------------------------------------------

const PASS_MIME_TYPE = 'application/vnd.apple.pkpass';
const MAX_LOG_ENTRIES = 20;
const MAX_LOG_LINE_CHARS = 500;

let _defaultDb;

function getDefaultDb() {
  if (!_defaultDb) {
    _defaultDb = getFirestore();
    try {
      _defaultDb.settings({ ignoreUndefinedProperties: true });
    } catch {
      // already initialized
    }
  }
  return _defaultDb;
}

/**
 * Splits `${enterpriseId}_${phoneDigits}` safely using `lastIndexOf('_')`
 * so `enterpriseId` values containing underscores are preserved.
 */
function parseSerialNumber(serial) {
  if (typeof serial !== 'string') return null;
  const clean = serial.trim();
  if (!clean) return null;

  const sepIdx = clean.lastIndexOf('_');
  if (sepIdx <= 0 || sepIdx === clean.length - 1) return null;

  const enterpriseId = clean.slice(0, sepIdx).trim();
  const phoneDigits = clean.slice(sepIdx + 1).trim();

  if (!enterpriseId || !/^\d+$/.test(phoneDigits)) {
    return null;
  }

  return { enterpriseId, phoneDigits };
}

/**
 * Parses `Authorization: ApplePass <token>` (case-insensitive prefix)
 * and returns the token string or `null`.
 */
function extractApplePassAuthToken(authHeader) {
  if (typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^\s*ApplePass\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

function safeDecodeURIComponent(value) {
  try {
    return decodeURIComponent(String(value));
  } catch {
    return null;
  }
}

function getHeader(req, name) {
  const lower = String(name).toLowerCase();
  if (typeof req?.get === 'function') {
    const val = req.get(lower);
    if (val !== undefined) return val;
  }
  const headers = req?.headers;
  if (!headers || typeof headers !== 'object') return undefined;
  if (headers[lower] !== undefined) return headers[lower];
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function setHeader(res, name, value) {
  if (typeof res?.setHeader === 'function') {
    res.setHeader(name, value);
  } else if (typeof res?.set === 'function') {
    res.set(name, value);
  }
}

function sendStatus(res, statusCode, jsonBody) {
  res.status(statusCode);
  if (jsonBody !== undefined && typeof res.json === 'function') {
    res.json(jsonBody);
    return;
  }
  if (typeof res.end === 'function') {
    res.end();
  } else if (typeof res.send === 'function') {
    res.send('');
  }
}

function toTimestampMs(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === 'object') {
    if (typeof value.toMillis === 'function') {
      const ms = value.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof value.seconds === 'number') {
      return value.seconds * 1000;
    }
    if (typeof value._seconds === 'number') {
      return value._seconds * 1000;
    }
    return 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) ? num : 0;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function getCardLastUpdatedMs(card) {
  if (!card || typeof card !== 'object') return 0;
  return (
    toTimestampMs(card.lastUpdatedAt) ||
    toTimestampMs(card.applePassUpdatedAt) ||
    toTimestampMs(card.updatedAt) ||
    toTimestampMs(card.createdAt) ||
    0
  );
}

async function verifyCardAppleAuthToken({ db, enterpriseId, phoneDigits, authHeader, hmacSecret }) {
  const provided = extractApplePassAuthToken(authHeader);
  if (!provided || !hmacSecret || !db || !enterpriseId || !phoneDigits) {
    return { ok: false };
  }

  const expected = await readAppleCardAuthToken({
    db,
    enterpriseId,
    phoneDigits,
    hmacSecret,
  });

  if (!expected) return { ok: false };

  const actualBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false };
  }

  return { ok: true, authToken: expected };
}

function buildRegistrationDocId(deviceId, serial) {
  return `${encodeURIComponent(deviceId)}_${encodeURIComponent(serial)}`;
}

function normalizeRoutePath(subPath) {
  const raw = typeof subPath === 'string' ? subPath : '';
  const withoutQuery = raw.split('?')[0];
  let clean = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  if (clean.length > 1) {
    clean = clean.replace(/\/+$/, '');
  }
  return clean.replace(/^\/wallet(?=\/)/, '');
}

function extractQueryParam(req, subPath, key) {
  if (req?.query && req.query[key] !== undefined) {
    return req.query[key];
  }
  const source = typeof subPath === 'string' && subPath.includes('?') ? subPath : req?.url || '';
  const qIdx = source.indexOf('?');
  if (qIdx === -1) return undefined;
  const params = new URLSearchParams(source.slice(qIdx + 1));
  const val = params.get(key);
  return val === null ? undefined : val;
}

function sanitizeFilenameSlug(rawSlug) {
  const clean = String(rawSlug || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 60);
  return clean || 'cartao';
}

async function loadEnterpriseAndStore(db, enterpriseId) {
  const entSnap = await db.doc(`enterprises/${enterpriseId}`).get();
  if (!entSnap || !entSnap.exists) return null;
  const entData = entSnap.data() || {};
  const enterprise = { id: enterpriseId, ...entData };
  const store =
    entData.onlineStore && typeof entData.onlineStore === 'object' ? entData.onlineStore : {};
  const loyaltyConfig =
    store.loyalty && typeof store.loyalty === 'object' ? store.loyalty : {};
  return { enterprise, store, loyaltyConfig };
}

/**
 * Handles all 6 Apple Wallet HTTP routes (5 PassKit Web Service endpoints + Safari `.pkpass` download).
 * Returns `true` if the route matched and a response was sent, or `false` if unrelated.
 */
async function handleAppleWalletRoute(req, res, subPath, deps = {}) {
  const method = String(req?.method || 'GET').toUpperCase();
  const routePath = normalizeRoutePath(subPath);

  const downloadMatch = method === 'GET' ? routePath.match(/^\/passes\/apple\/([^/]+)\.pkpass$/) : null;
  const registerMatch =
    method === 'POST' || method === 'DELETE'
      ? routePath.match(/^\/apple\/v1\/devices\/([^/]+)\/registrations\/([^/]+)\/([^/]+)$/)
      : null;
  const listSerialsMatch =
    method === 'GET'
      ? routePath.match(/^\/apple\/v1\/devices\/([^/]+)\/registrations\/([^/]+)$/)
      : null;
  const getPassMatch =
    method === 'GET' ? routePath.match(/^\/apple\/v1\/passes\/([^/]+)\/([^/]+)$/) : null;
  const logMatch = method === 'POST' && routePath === '/apple/v1/log';

  if (!downloadMatch && !registerMatch && !listSerialsMatch && !getPassMatch && !logMatch) {
    return false;
  }

  // Route 6: POST /apple/v1/log
  if (logMatch) {
    const rawLogs = req?.body?.logs;
    if (Array.isArray(rawLogs) && rawLogs.length > 0) {
      const safeLogs = rawLogs
        .slice(0, MAX_LOG_ENTRIES)
        .map((entry) => String(entry ?? '').slice(0, MAX_LOG_LINE_CHARS));
      console.warn('[apple-passkit-log]', safeLogs);
    }
    sendStatus(res, 200);
    return true;
  }

  const db = deps.db || getDefaultDb();
  const baseUrl = String(
    deps.baseUrl !== undefined ? deps.baseUrl : process.env.PUBLIC_STOREFRONT_BASE_URL || ''
  ).trim();
  const loadSecretsFn = deps.loadSecretsFn || loadPlatformWalletSecrets;
  const buildPkpassFn = deps.buildPkpassFn || buildSignedPkpassBuffer;
  const verifyDownloadTokenFn = deps.verifyDownloadTokenFn || verifyAppleDownloadToken;
  const fetchLogoFn = deps.fetchLogoFn || fetchPngOrFallback;

  // Route 1: GET /passes/apple/:downloadToken.pkpass
  if (downloadMatch) {
    const downloadToken = safeDecodeURIComponent(downloadMatch[1]);
    if (!downloadToken) {
      sendStatus(res, 401, { error: 'invalid_token' });
      return true;
    }

    const secrets = await loadSecretsFn(db);
    const verified = verifyDownloadTokenFn(downloadToken, secrets?.qrHmacSecret);
    if (!verified || !verified.ok) {
      sendStatus(res, 401, { error: verified?.reason || 'invalid_or_expired_token' });
      return true;
    }

    if (!secrets?.apple?.enabled) {
      sendStatus(res, 503, { error: 'apple_wallet_not_configured' });
      return true;
    }

    const { enterpriseId, phoneDigits } = verified;
    const loaded = await loadEnterpriseAndStore(db, enterpriseId);
    if (!loaded) {
      sendStatus(res, 404, { error: 'enterprise_not_found' });
      return true;
    }

    const { enterprise, store, loyaltyConfig } = loaded;
    const storeName = String(store.storeName || enterprise.name || '').trim();

    let card = await ensureOrBackfillLoyaltyCard({
      db,
      enterpriseId,
      phoneDigits,
      loyaltyConfig,
      storeName,
      hmacSecret: secrets.qrHmacSecret,
      issuerId: secrets.google?.issuerId || '',
    });

    const authToken = await ensureAppleCardAuthToken({
      db,
      enterpriseId,
      phoneDigits,
      hmacSecret: secrets.qrHmacSecret,
    });

    const refreshedSnap = await db.doc(`enterprises/${enterpriseId}/loyaltyCards/${phoneDigits}`).get();
    if (refreshedSnap && refreshedSnap.exists) {
      card = refreshedSnap.data() || card;
    }

    const logoPngBuffer = store.logoUrl ? await fetchLogoFn(store.logoUrl) : null;
    const pkpassBuffer = await buildPkpassFn({
      card,
      store,
      enterprise,
      loyaltyConfig,
      appleConfig: secrets.apple,
      baseUrl,
      authToken,
      qrPayload: card.qrPayload,
      logoPngBuffer,
    });

    const safeSlug = sanitizeFilenameSlug(store.slug || enterpriseId);
    setHeader(res, 'Content-Type', PASS_MIME_TYPE);
    setHeader(res, 'Content-Disposition', `attachment; filename="fidelidade-${safeSlug}.pkpass"`);
    setHeader(res, 'Cache-Control', 'no-store');
    res.status(200).send(pkpassBuffer);
    return true;
  }

  // Route 2 & 3: POST / DELETE /apple/v1/devices/:deviceId/registrations/:passTypeId/:serial
  if (registerMatch) {
    const deviceId = safeDecodeURIComponent(registerMatch[1]);
    const passTypeId = safeDecodeURIComponent(registerMatch[2]);
    const serial = safeDecodeURIComponent(registerMatch[3]);

    const parsed = parseSerialNumber(serial);
    if (!deviceId || !passTypeId || !parsed) {
      sendStatus(res, 401);
      return true;
    }

    const secrets = await loadSecretsFn(db);
    if (!secrets?.apple?.passTypeIdentifier || passTypeId !== secrets.apple.passTypeIdentifier) {
      sendStatus(res, 401);
      return true;
    }

    const cardSnap = await db
      .doc(`enterprises/${parsed.enterpriseId}/loyaltyCards/${parsed.phoneDigits}`)
      .get();
    if (!cardSnap || !cardSnap.exists) {
      sendStatus(res, 401);
      return true;
    }

    const card = cardSnap.data() || {};
    const authCheck = await verifyCardAppleAuthToken({
      db,
      enterpriseId: parsed.enterpriseId,
      phoneDigits: parsed.phoneDigits,
      authHeader: getHeader(req, 'authorization'),
      hmacSecret: secrets.qrHmacSecret,
    });
    if (!authCheck.ok) {
      sendStatus(res, 401);
      return true;
    }

    const regDocId = buildRegistrationDocId(deviceId, serial);
    const regRef = db.collection('walletPassRegistrations').doc(regDocId);

    if (method === 'DELETE') {
      const existingSnap = await regRef.get();
      if (existingSnap && existingSnap.exists) {
        await regRef.delete();
      }
      sendStatus(res, 200);
      return true;
    }

    // POST registration
    const pushToken = typeof req?.body?.pushToken === 'string' ? req.body.pushToken.trim() : '';
    if (!pushToken) {
      sendStatus(res, 400, { error: 'pushToken is required' });
      return true;
    }

    const nowIso = new Date().toISOString();
    const existingSnap = await regRef.get();
    if (existingSnap && existingSnap.exists) {
      await regRef.set({ pushToken, updatedAt: nowIso }, { merge: true });
      sendStatus(res, 200);
      return true;
    }

    await regRef.set({
      deviceLibraryIdentifier: deviceId,
      pushToken,
      passTypeIdentifier: passTypeId,
      serialNumber: serial,
      enterpriseId: parsed.enterpriseId,
      phoneDigits: parsed.phoneDigits,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    sendStatus(res, 201);
    return true;
  }

  // Route 4: GET /apple/v1/devices/:deviceId/registrations/:passTypeId
  if (listSerialsMatch) {
    const deviceId = safeDecodeURIComponent(listSerialsMatch[1]);
    const passTypeId = safeDecodeURIComponent(listSerialsMatch[2]);
    if (!deviceId || !passTypeId) {
      sendStatus(res, 204);
      return true;
    }

    const snap = await db
      .collection('walletPassRegistrations')
      .where('deviceLibraryIdentifier', '==', deviceId)
      .where('passTypeIdentifier', '==', passTypeId)
      .get();

    const docs = snap?.docs || [];
    if (docs.length === 0) {
      sendStatus(res, 204);
      return true;
    }

    const sinceRaw = extractQueryParam(req, subPath, 'passesUpdatedSince');
    const hasSince = sinceRaw !== undefined && String(sinceRaw).trim() !== '';
    const sinceMs = hasSince ? toTimestampMs(sinceRaw) : 0;

    const serialNumbers = [];
    let maxUpdatedMs = 0;

    for (const doc of docs) {
      const reg = doc.data() || {};
      const serial = String(reg.serialNumber || '').trim();
      const parsed =
        reg.enterpriseId && reg.phoneDigits
          ? { enterpriseId: reg.enterpriseId, phoneDigits: reg.phoneDigits }
          : parseSerialNumber(serial);

      if (!serial || !parsed) continue;

      const cardSnap = await db
        .doc(`enterprises/${parsed.enterpriseId}/loyaltyCards/${parsed.phoneDigits}`)
        .get();
      if (!cardSnap || !cardSnap.exists) continue;

      const card = cardSnap.data() || {};
      const updatedMs = getCardLastUpdatedMs(card);

      if (hasSince && updatedMs <= sinceMs) {
        continue;
      }

      serialNumbers.push(serial);
      if (updatedMs > maxUpdatedMs) {
        maxUpdatedMs = updatedMs;
      }
    }

    if (serialNumbers.length === 0) {
      sendStatus(res, 204);
      return true;
    }

    res.status(200).json({
      lastUpdated: String(maxUpdatedMs),
      serialNumbers,
    });
    return true;
  }

  // Route 5: GET /apple/v1/passes/:passTypeId/:serial
  if (getPassMatch) {
    const passTypeId = safeDecodeURIComponent(getPassMatch[1]);
    const serial = safeDecodeURIComponent(getPassMatch[2]);
    const parsed = parseSerialNumber(serial);

    if (!passTypeId || !parsed) {
      sendStatus(res, 401);
      return true;
    }

    const secrets = await loadSecretsFn(db);
    if (!secrets?.apple?.passTypeIdentifier || passTypeId !== secrets.apple.passTypeIdentifier) {
      sendStatus(res, 401);
      return true;
    }

    const cardSnap = await db
      .doc(`enterprises/${parsed.enterpriseId}/loyaltyCards/${parsed.phoneDigits}`)
      .get();
    if (!cardSnap || !cardSnap.exists) {
      sendStatus(res, 401);
      return true;
    }

    const card = cardSnap.data() || {};
    const authCheck = await verifyCardAppleAuthToken({
      db,
      enterpriseId: parsed.enterpriseId,
      phoneDigits: parsed.phoneDigits,
      authHeader: getHeader(req, 'authorization'),
      hmacSecret: secrets.qrHmacSecret,
    });
    if (!authCheck.ok) {
      sendStatus(res, 401);
      return true;
    }

    const updatedMs = getCardLastUpdatedMs(card) || Date.now();
    const ifModifiedSince = getHeader(req, 'if-modified-since');
    if (typeof ifModifiedSince === 'string' && ifModifiedSince.trim()) {
      const imsMs = Date.parse(ifModifiedSince);
      if (Number.isFinite(imsMs) && Math.floor(updatedMs / 1000) <= Math.floor(imsMs / 1000)) {
        sendStatus(res, 304);
        return true;
      }
    }

    if (!secrets?.apple?.enabled) {
      sendStatus(res, 503, { error: 'apple_wallet_not_configured' });
      return true;
    }

    const loaded = await loadEnterpriseAndStore(db, parsed.enterpriseId);
    if (!loaded) {
      sendStatus(res, 404, { error: 'enterprise_not_found' });
      return true;
    }

    const { enterprise, store, loyaltyConfig } = loaded;
    const logoPngBuffer = store.logoUrl ? await fetchLogoFn(store.logoUrl) : null;
    const pkpassBuffer = await buildPkpassFn({
      card,
      store,
      enterprise,
      loyaltyConfig,
      appleConfig: secrets.apple,
      baseUrl,
      authToken: authCheck.authToken,
      qrPayload: card.qrPayload,
      logoPngBuffer,
    });

    setHeader(res, 'Content-Type', PASS_MIME_TYPE);
    setHeader(res, 'Last-Modified', new Date(updatedMs).toUTCString());
    setHeader(res, 'Cache-Control', 'no-cache');
    res.status(200).send(pkpassBuffer);
    return true;
  }

  return false;
}

module.exports = {
  parseSerialNumber,
  extractApplePassAuthToken,
  handleAppleWalletRoute,
};
