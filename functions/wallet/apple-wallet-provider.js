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
 * Reads and decrypts the Apple PassKit auth token from the server-only
 * `enterprises/{enterpriseId}/secrets/wallet_{phoneDigits}` document.
 * Includes a read-only fallback to legacy `loyaltyCards/{phoneDigits}` docs.
 */
async function readAppleCardAuthToken({ db, enterpriseId, phoneDigits, hmacSecret }) {
  const cleanEnterprise = String(enterpriseId || '').trim();
  const cleanPhone = String(phoneDigits || '').trim();
  const secret = String(hmacSecret || '');

  if (!db || !cleanEnterprise || !cleanPhone || !secret) {
    return null;
  }

  const secretRef = db.doc(`enterprises/${cleanEnterprise}/secrets/wallet_${cleanPhone}`);
  const secretSnap = await secretRef.get();
  const secretData = secretSnap && secretSnap.exists ? secretSnap.data() || {} : {};

  if (typeof secretData.appleAuthTokenEnc === 'string' && secretData.appleAuthTokenEnc.trim()) {
    try {
      const decrypted = decryptSmallSecret(secretData.appleAuthTokenEnc, secret);
      if (decrypted.length >= 16) {
        return decrypted;
      }
    } catch {
      return null;
    }
  }

  // Read-only fallback for legacy docs that still had appleAuthTokenEnc on loyaltyCards
  const cardRef = db.doc(`enterprises/${cleanEnterprise}/loyaltyCards/${cleanPhone}`);
  const cardSnap = await cardRef.get();
  const cardData = cardSnap && cardSnap.exists ? cardSnap.data() || {} : {};
  if (typeof cardData.appleAuthTokenEnc === 'string' && cardData.appleAuthTokenEnc.trim()) {
    try {
      const decrypted = decryptSmallSecret(cardData.appleAuthTokenEnc, secret);
      if (decrypted.length >= 16) {
        return decrypted;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Ensures `enterprises/{enterpriseId}/secrets/wallet_{phoneDigits}` has an encrypted
 * Apple PassKit auth token (`appleAuthTokenEnc`, >= 16 chars plaintext) and its SHA-256 hash
 * (`appleAuthTokenHash`), while storing ONLY non-secret metadata (`appleSerialNumber`,
 * `appleWalletIssuedAt`) on `enterprises/{enterpriseId}/loyaltyCards/{phoneDigits}`.
 * Returns the plaintext token.
 */
async function ensureAppleCardAuthToken({ db, enterpriseId, phoneDigits, hmacSecret }) {
  const cleanEnterprise = String(enterpriseId || '').trim();
  const cleanPhone = String(phoneDigits || '').trim();
  const secret = String(hmacSecret || '');

  if (!db || !cleanEnterprise || !cleanPhone || !secret) {
    throw new Error('db, enterpriseId, phoneDigits and hmacSecret are required');
  }

  const serialNumber = `${cleanEnterprise}_${cleanPhone}`;
  const secretRef = db.doc(`enterprises/${cleanEnterprise}/secrets/wallet_${cleanPhone}`);
  const cardRef = db.doc(`enterprises/${cleanEnterprise}/loyaltyCards/${cleanPhone}`);
  const [secretSnap, cardSnap] = await Promise.all([secretRef.get(), cardRef.get()]);
  const existingSecret = secretSnap && secretSnap.exists ? secretSnap.data() || {} : {};
  const existingCard = cardSnap && cardSnap.exists ? cardSnap.data() || {} : {};
  const nowIso = new Date().toISOString();

  if (
    typeof existingSecret.appleAuthTokenEnc === 'string' &&
    existingSecret.appleAuthTokenEnc.trim()
  ) {
    try {
      const decrypted = decryptSmallSecret(existingSecret.appleAuthTokenEnc, secret);
      if (decrypted.length >= 16) {
        const expectedHash = crypto.createHash('sha256').update(decrypted).digest('hex');
        if (existingSecret.appleAuthTokenHash !== expectedHash) {
          await secretRef.set(
            { appleAuthTokenHash: expectedHash, updatedAt: nowIso },
            { merge: true }
          );
        }
        const cardPatch = {};
        if (!existingCard.appleSerialNumber) {
          cardPatch.appleSerialNumber = serialNumber;
        }
        if (!existingCard.appleWalletIssuedAt) {
          cardPatch.appleWalletIssuedAt = nowIso;
        }
        if (Object.keys(cardPatch).length > 0) {
          cardPatch.updatedAt = nowIso;
          await cardRef.set(cardPatch, { merge: true });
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

  await Promise.all([
    secretRef.set(
      {
        appleAuthTokenEnc,
        appleAuthTokenHash,
        updatedAt: nowIso,
      },
      { merge: true }
    ),
    cardRef.set(
      {
        appleSerialNumber: existingCard.appleSerialNumber || serialNumber,
        appleWalletIssuedAt: existingCard.appleWalletIssuedAt || nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    ),
  ]);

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
  readAppleCardAuthToken,
  ensureAppleCardAuthToken,
  pushApplePassUpdatesForCard,
};
