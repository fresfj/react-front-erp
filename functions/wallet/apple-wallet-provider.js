const crypto = require('node:crypto');

const {
  encryptSmallSecret,
  decryptSmallSecret,
  parseAppleP12Credentials,
} = require('./wallet-secrets');
const { sendApnsPassUpdate } = require('./apple-apns-client');

// ----------------------------------------------------------------------
// Apple Wallet Provider: stateless HMAC download tokens, per-card auth
// token management, and APNs fan-out with stale registration cleanup.
// ----------------------------------------------------------------------

const DEFAULT_DOWNLOAD_TTL_MS = 120_000; // 2 minutes

/**
 * Creates a stateless HMAC-SHA256 signed download token for Safari iOS `.pkpass` downloads.
 * Format: `<base64url(enterpriseId|phoneDigits|expMs)>.<base64url(hmac)>`.
 */
function createAppleDownloadToken({
  enterpriseId,
  phoneDigits,
  hmacSecret,
  nowMs = Date.now(),
  ttlMs = DEFAULT_DOWNLOAD_TTL_MS,
}) {
  const cleanEnterprise = String(enterpriseId || '').trim();
  const cleanPhone = String(phoneDigits || '').trim();
  const secret = String(hmacSecret || '');

  if (!cleanEnterprise || !cleanPhone || !secret) {
    throw new Error('enterpriseId, phoneDigits and hmacSecret are required');
  }

  const expMs = Math.floor(Number(nowMs) + Number(ttlMs));
  const payload = `${cleanEnterprise}|${cleanPhone}|${expMs}`;
  const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url');
  const sigB64 = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');

  return `${payloadB64}.${sigB64}`;
}

/**
 * Verifies a download token created by `createAppleDownloadToken`.
 * Uses constant-time signature verification and enforces expiration.
 */
function verifyAppleDownloadToken(token, hmacSecret, nowMs = Date.now()) {
  if (typeof token !== 'string' || !token.trim()) {
    return { ok: false, reason: 'empty_token' };
  }
  const secret = String(hmacSecret || '');
  if (!secret) {
    return { ok: false, reason: 'missing_secret' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: 'malformed_token' };
  }

  const [payloadB64, sigB64] = parts;
  const expectedSigB64 = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');

  const actualBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, reason: 'invalid_signature' };
  }

  let decoded;
  try {
    decoded = Buffer.from(payloadB64, 'base64url').toString('utf8');
  } catch {
    return { ok: false, reason: 'invalid_payload' };
  }

  const payloadParts = decoded.split('|');
  if (payloadParts.length !== 3) {
    return { ok: false, reason: 'invalid_payload' };
  }

  const [enterpriseId, phoneDigits, expStr] = payloadParts;
  const expMs = Number(expStr);
  if (!enterpriseId || !phoneDigits || !Number.isFinite(expMs)) {
    return { ok: false, reason: 'invalid_payload' };
  }

  if (expMs < nowMs) {
    return { ok: false, reason: 'expired' };
  }

  return {
    ok: true,
    enterpriseId,
    phoneDigits,
  };
}

/**
 * Ensures `enterprises/{enterpriseId}/loyaltyCards/{phoneDigits}` has an encrypted
 * Apple PassKit auth token (`appleAuthTokenEnc`, >= 16 chars plaintext), its SHA-256 hash
 * (`appleAuthTokenHash`), and `appleSerialNumber`. Returns the plaintext token.
 */
async function ensureAppleCardAuthToken({ db, enterpriseId, phoneDigits, hmacSecret }) {
  const cleanEnterprise = String(enterpriseId || '').trim();
  const cleanPhone = String(phoneDigits || '').trim();
  const secret = String(hmacSecret || '');

  if (!db || !cleanEnterprise || !cleanPhone || !secret) {
    throw new Error('db, enterpriseId, phoneDigits and hmacSecret are required');
  }

  const serialNumber = `${cleanEnterprise}_${cleanPhone}`;
  const cardRef = db.doc(`enterprises/${cleanEnterprise}/loyaltyCards/${cleanPhone}`);
  const snap = await cardRef.get();
  const existing = snap && snap.exists ? snap.data() || {} : {};

  if (typeof existing.appleAuthTokenEnc === 'string' && existing.appleAuthTokenEnc.trim()) {
    try {
      const decrypted = decryptSmallSecret(existing.appleAuthTokenEnc, secret);
      if (decrypted.length >= 16) {
        const patch = {};
        if (!existing.appleSerialNumber) {
          patch.appleSerialNumber = serialNumber;
        }
        const expectedHash = crypto.createHash('sha256').update(decrypted).digest('hex');
        if (existing.appleAuthTokenHash !== expectedHash) {
          patch.appleAuthTokenHash = expectedHash;
        }
        if (Object.keys(patch).length > 0) {
          patch.updatedAt = new Date().toISOString();
          await cardRef.set(patch, { merge: true });
        }
        return decrypted;
      }
    } catch {
      // Fall through to generate a fresh token if key rotated or payload corrupted
    }
  }

  const plainToken = crypto.randomBytes(16).toString('hex'); // 32 chars (>= 16)
  const appleAuthTokenEnc = encryptSmallSecret(plainToken, secret);
  const appleAuthTokenHash = crypto.createHash('sha256').update(plainToken).digest('hex');
  const nowIso = new Date().toISOString();

  await cardRef.set(
    {
      appleSerialNumber: existing.appleSerialNumber || serialNumber,
      appleAuthTokenEnc,
      appleAuthTokenHash,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  return plainToken;
}

/**
 * Fans out silent APNs pass update notifications to all registered iOS devices for a card.
 * Deletes stale `walletPassRegistrations` documents when APNs returns `410 Unregistered`
 * or `BadDeviceToken`.
 */
async function pushApplePassUpdatesForCard({
  db,
  enterpriseId,
  phoneDigits,
  appleConfig = {},
  sendPushFn = sendApnsPassUpdate,
}) {
  const passTypeIdentifier = String(appleConfig.passTypeIdentifier || '').trim();
  if (!db || !enterpriseId || !phoneDigits || !passTypeIdentifier) {
    return { attempted: 0, sent: 0, cleaned: 0, errors: [] };
  }

  const snap = await db
    .collection('walletPassRegistrations')
    .where('enterpriseId', '==', enterpriseId)
    .where('phoneDigits', '==', phoneDigits)
    .where('passTypeIdentifier', '==', passTypeIdentifier)
    .get();

  const docs = snap?.docs || [];
  if (docs.length === 0) {
    return { attempted: 0, sent: 0, cleaned: 0, errors: [] };
  }

  let certPem = appleConfig.certPem || '';
  let keyPem = appleConfig.keyPem || '';
  if (!certPem || !keyPem) {
    const parsed = parseAppleP12Credentials(appleConfig.p12Base64, appleConfig.p12Password);
    certPem = parsed.certPem;
    keyPem = parsed.keyPem;
  }

  let attempted = 0;
  let sent = 0;
  let cleaned = 0;
  const errors = [];

  for (const doc of docs) {
    const data = doc.data() || {};
    const pushToken = String(data.pushToken || '').trim();
    if (!pushToken) continue;

    attempted += 1;
    try {
      const result = await sendPushFn({
        pushToken,
        passTypeIdentifier,
        certPem,
        keyPem,
      });

      if (result?.ok) {
        sent += 1;
      } else if (result?.unregistered === true) {
        await doc.ref.delete();
        cleaned += 1;
      } else {
        errors.push({
          registrationId: doc.id,
          status: result?.status || 0,
          reason: result?.reason || 'apns_push_failed',
        });
      }
    } catch (err) {
      errors.push({
        registrationId: doc.id,
        status: 0,
        reason: err?.message || 'apns_push_exception',
      });
    }
  }

  return { attempted, sent, cleaned, errors };
}

module.exports = {
  DEFAULT_DOWNLOAD_TTL_MS,
  createAppleDownloadToken,
  verifyAppleDownloadToken,
  ensureAppleCardAuthToken,
  pushApplePassUpdatesForCard,
};
