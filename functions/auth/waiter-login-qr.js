const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');

const ALL_MEMBER_PERMISSION_KEYS = [
  'pos',
  'tables',
  'customers',
  'cash_close',
  'batches_read',
  'products',
  'suppliers',
  'processing',
  'batches_write',
  'dre',
];

const DEFAULT_OPERATOR_PERMISSIONS = ['pos', 'customers', 'cash_close', 'batches_read'];

function canonicalWaiterLoginQr(enterpriseId, uid, version) {
  return `W1.${enterpriseId}.${uid}.${version}`;
}

function hmacBase64Url(secret, canonical) {
  return crypto.createHmac('sha256', secret).update(canonical).digest('base64url');
}

function signWaiterLoginQr(secret, enterpriseId, uid, version) {
  const canonical = canonicalWaiterLoginQr(enterpriseId, uid, version);
  return `${canonical}.${hmacBase64Url(secret, canonical)}`;
}

function parseWaiterLoginQrPayload(payload) {
  const raw = String(payload || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 5) return null;
  const [prefix, enterpriseId, uid, versionRaw, hmac] = parts;
  if (prefix !== 'W1') return null;
  if (!enterpriseId || !uid || enterpriseId.includes('.') || uid.includes('.')) return null;
  if (!/^[1-9][0-9]*$/.test(versionRaw)) return null;
  if (!hmac || !/^[A-Za-z0-9_-]+$/.test(hmac)) return null;
  return { enterpriseId, uid, version: Number(versionRaw), hmac };
}

function verifyWaiterLoginQrPayload(secret, payload) {
  if (!secret) return null;
  const parsed = parseWaiterLoginQrPayload(payload);
  if (!parsed) return null;
  const expected = hmacBase64Url(
    secret,
    canonicalWaiterLoginQr(parsed.enterpriseId, parsed.uid, parsed.version)
  );
  const a = Buffer.from(parsed.hmac);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return {
    enterpriseId: parsed.enterpriseId,
    uid: parsed.uid,
    version: parsed.version,
  };
}

function getEffectivePermissions(role, customPermissions) {
  if (role === 'admin' || role === 'gestor') {
    return new Set(ALL_MEMBER_PERMISSION_KEYS);
  }
  if (Array.isArray(customPermissions) && customPermissions.length > 0) {
    return new Set(customPermissions);
  }
  return new Set(DEFAULT_OPERATOR_PERMISSIONS);
}

function canAccessWaiterApp(role, customPermissions) {
  return getEffectivePermissions(role, customPermissions).has('tables');
}

function readWaiterLoginQrSecret(env) {
  const value = String(env?.WAITER_LOGIN_QR_HMAC_SECRET || '').trim();
  return value || null;
}

function nowIsoDefault() {
  return new Date().toISOString();
}

function callerIp(request) {
  const ip = String(request.rawRequest?.ip || '').trim();
  return ip || '0.0.0.0';
}

function assertQrIds(enterpriseId, uid) {
  if (!enterpriseId || !uid || enterpriseId.includes('.') || uid.includes('.')) {
    throw new HttpsError('invalid-argument', 'enterpriseId and uid are required');
  }
}

function isExchangeIneligibilityError(err) {
  if (!err) return false;
  if (err instanceof HttpsError && err.code === 'failed-precondition') return true;
  const code = String(err.code || '');
  return code === 'auth/user-not-found' || code === 'user-not-found';
}

function assertQrManager(request, enterpriseId) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required');
  }
  const isPlat = request.auth.token.platformAdmin === true;
  const isTenantAdmin =
    request.auth.token.enterpriseId === enterpriseId &&
    (request.auth.token.role === 'admin' || request.auth.token.role === 'gestor');
  if (!isPlat && !isTenantAdmin) {
    throw new HttpsError('permission-denied', 'Enterprise admin or platformAdmin permission required');
  }
}

function memberPermissions(data) {
  return Array.isArray(data?.permissions) && data.permissions.length > 0
    ? data.permissions.map((item) => String(item))
    : null;
}

function createWaiterLoginQrHandlers({ db, auth, secret, nowIso = nowIsoDefault }) {
  function qrRef(enterpriseId, uid) {
    return db.doc(`enterprises/${enterpriseId}/waiterLoginQr/${uid}`);
  }

  function memberRef(enterpriseId, uid) {
    return db.doc(`enterprises/${enterpriseId}/members/${uid}`);
  }

  async function loadEligibleTarget(enterpriseId, uid) {
    const memberSnap = await memberRef(enterpriseId, uid).get();
    if (!memberSnap.exists) {
      throw new HttpsError('failed-precondition', 'Member cannot use waiter QR');
    }
    const member = memberSnap.data() || {};
    if (member.active === false) {
      throw new HttpsError('failed-precondition', 'Member cannot use waiter QR');
    }
    const role = member.role ? String(member.role) : null;
    const permissions = memberPermissions(member);
    if (!canAccessWaiterApp(role, permissions)) {
      throw new HttpsError('failed-precondition', 'Member cannot use waiter QR');
    }
    return { role, permissions };
  }

  async function assertExchangeRateLimit(request) {
    const ip = callerIp(request).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200);
    const windowMs = 10 * 60 * 1000;
    const windowId = Math.floor(Date.now() / windowMs);
    const ref = db.doc(`waiterLoginQrRateLimits/exchange_${ip}_${windowId}`);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const count = Number(snap.data()?.count || 0) + 1;
      if (count > 20) {
        throw new HttpsError('resource-exhausted', 'Muitas tentativas. Aguarde e tente de novo.');
      }
      tx.set(ref, { count, kind: 'exchange', updatedAt: nowIso() }, { merge: true });
    });
  }

  const handlers = {};

  handlers.generateWaiterLoginQr = async (request) => {
    const enterpriseId = String(request.data?.enterpriseId || '').trim();
    const uid = String(request.data?.uid || '').trim();
    const rotate = request.data?.rotate === true;
    assertQrIds(enterpriseId, uid);
    assertQrManager(request, enterpriseId);
    if (!secret) {
      throw new HttpsError('failed-precondition', 'QR secret missing');
    }
    await loadEligibleTarget(enterpriseId, uid);
    const ref = qrRef(enterpriseId, uid);
    const snap = await ref.get();
    const current = snap.exists ? snap.data() || {} : null;
    let version = 1;
    if (current && current.revoked !== true && !rotate) {
      version = Number(current.version) || 1;
    } else if (current) {
      version = (Number(current.version) || 0) + 1;
    }
    const stamp = nowIso();
    await ref.set({
      enterpriseId,
      uid,
      version,
      revoked: false,
      generatedAt: current && current.revoked !== true && !rotate ? current.generatedAt || stamp : stamp,
      generatedBy: request.auth.uid,
      updatedAt: stamp,
    });
    return { exists: true, payload: signWaiterLoginQr(secret, enterpriseId, uid, version) };
  };

  handlers.getWaiterLoginQr = async (request) => {
    const enterpriseId = String(request.data?.enterpriseId || '').trim();
    const uid = String(request.data?.uid || '').trim();
    assertQrIds(enterpriseId, uid);
    assertQrManager(request, enterpriseId);
    if (!secret) {
      throw new HttpsError('failed-precondition', 'QR secret missing');
    }
    await loadEligibleTarget(enterpriseId, uid);
    const snap = await qrRef(enterpriseId, uid).get();
    if (!snap.exists || snap.data()?.revoked === true) {
      return { exists: false };
    }
    const version = Number(snap.data()?.version) || 0;
    if (version < 1) return { exists: false };
    return { exists: true, payload: signWaiterLoginQr(secret, enterpriseId, uid, version) };
  };

  handlers.revokeWaiterLoginQr = async (request) => {
    const enterpriseId = String(request.data?.enterpriseId || '').trim();
    const uid = String(request.data?.uid || '').trim();
    assertQrIds(enterpriseId, uid);
    assertQrManager(request, enterpriseId);
    const ref = qrRef(enterpriseId, uid);
    const snap = await ref.get();
    if (!snap.exists) return { revoked: true };
    await ref.set({ revoked: true, updatedAt: nowIso() }, { merge: true });
    return { revoked: true };
  };

  handlers.exchangeWaiterLoginQr = async (request) => {
    if (!secret) {
      throw new HttpsError('failed-precondition', 'QR secret missing');
    }
    await assertExchangeRateLimit(request);
    const verified = verifyWaiterLoginQrPayload(secret, request.data?.payload);
    if (!verified) {
      throw new HttpsError('permission-denied', 'Invalid QR');
    }
    const snap = await qrRef(verified.enterpriseId, verified.uid).get();
    const data = snap.exists ? snap.data() || {} : null;
    if (!data || data.revoked === true || Number(data.version) !== verified.version) {
      throw new HttpsError('permission-denied', 'Invalid QR');
    }
    try {
      await loadEligibleTarget(verified.enterpriseId, verified.uid);
      await auth.getUser(verified.uid);
    } catch (err) {
      if (isExchangeIneligibilityError(err)) {
        throw new HttpsError('permission-denied', 'Invalid QR');
      }
      throw err;
    }
    const customToken = await auth.createCustomToken(verified.uid);
    return { customToken };
  };

  return handlers;
}

function defaultHandlers() {
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore } = require('firebase-admin/firestore');
  return createWaiterLoginQrHandlers({
    db: getFirestore(),
    auth: getAuth(),
    secret: readWaiterLoginQrSecret(process.env),
  });
}

const handlers = {
  generateWaiterLoginQr: (request) => defaultHandlers().generateWaiterLoginQr(request),
  getWaiterLoginQr: (request) => defaultHandlers().getWaiterLoginQr(request),
  revokeWaiterLoginQr: (request) => defaultHandlers().revokeWaiterLoginQr(request),
  exchangeWaiterLoginQr: (request) => defaultHandlers().exchangeWaiterLoginQr(request),
};

module.exports = {
  canonicalWaiterLoginQr,
  signWaiterLoginQr,
  parseWaiterLoginQrPayload,
  verifyWaiterLoginQrPayload,
  canAccessWaiterApp,
  readWaiterLoginQrSecret,
  createWaiterLoginQrHandlers,
  handlers,
};
