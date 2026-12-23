const test = require('node:test');
const assert = require('node:assert/strict');
const forge = require('node-forge');

const {
  parseSerialNumber,
  extractApplePassAuthToken,
  handleAppleWalletRoute,
} = require('./passkit-webservice');
const { createAppleDownloadToken } = require('./apple-wallet-provider');
const { encryptSmallSecret } = require('./wallet-secrets');

// ----------------------------------------------------------------------
// Synthetic certificates, in-memory Firestore & HTTP mock helpers
// ----------------------------------------------------------------------

const HMAC_SECRET = 'a'.repeat(64);
const PASS_TYPE_ID = 'pass.br.com.example.loyalty';
const TEAM_ID = 'TEAM987654';
const BASE_URL = 'https://loja.example.com';

function createSyntheticAppleCertBundle() {
  const now = new Date();
  const notBefore = new Date(now.getTime() - 60_000);
  const notAfter = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  const wwdrKeys = forge.pki.rsa.generateKeyPair(1024);
  const wwdrCert = forge.pki.createCertificate();
  wwdrCert.publicKey = wwdrKeys.publicKey;
  wwdrCert.serialNumber = '01';
  wwdrCert.validity.notBefore = notBefore;
  wwdrCert.validity.notAfter = notAfter;
  const wwdrAttrs = [
    { name: 'commonName', value: 'Apple Worldwide Developer Relations Certification Authority' },
    { name: 'organizationName', value: 'Apple Inc.' },
  ];
  wwdrCert.setSubject(wwdrAttrs);
  wwdrCert.setIssuer(wwdrAttrs);
  wwdrCert.setExtensions([{ name: 'basicConstraints', cA: true }]);
  wwdrCert.sign(wwdrKeys.privateKey, forge.md.sha256.create());
  const wwdrCertPem = forge.pki.certificateToPem(wwdrCert);

  const passKeys = forge.pki.rsa.generateKeyPair(1024);
  const passCert = forge.pki.createCertificate();
  passCert.publicKey = passKeys.publicKey;
  passCert.serialNumber = '02';
  passCert.validity.notBefore = notBefore;
  passCert.validity.notAfter = notAfter;
  const passAttrs = [
    { name: 'commonName', value: `Pass Type ID: ${PASS_TYPE_ID}` },
    { name: 'organizationalUnitName', value: TEAM_ID },
    { name: 'organizationName', value: 'ERP Minimals Test' },
  ];
  passCert.setSubject(passAttrs);
  passCert.setIssuer(wwdrAttrs);
  passCert.sign(wwdrKeys.privateKey, forge.md.sha256.create());

  const password = 'wallet-test-password';
  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(passKeys.privateKey, [passCert], password, {
    algorithm: '3des',
  });
  const p12Base64 = forge.util.encode64(forge.asn1.toDer(p12Asn1).getBytes());

  return {
    enabled: true,
    passTypeIdentifier: PASS_TYPE_ID,
    teamIdentifier: TEAM_ID,
    organizationName: 'ERP Minimals Test',
    p12Base64,
    p12Password: password,
    wwdrCertPem,
  };
}

const SYNTHETIC_APPLE = createSyntheticAppleCertBundle();

function createMemoryDb(initialDocs = {}) {
  const store = new Map();
  for (const [docPath, data] of Object.entries(initialDocs)) {
    store.set(docPath, structuredClone(data));
  }

  function makeDocRef(fullPath) {
    return {
      path: fullPath,
      id: fullPath.split('/').pop(),
      async get() {
        const exists = store.has(fullPath);
        return {
          exists,
          id: fullPath.split('/').pop(),
          ref: makeDocRef(fullPath),
          data: () => (exists ? structuredClone(store.get(fullPath)) : undefined),
        };
      },
      async set(payload, options = {}) {
        const clean = structuredClone(payload);
        if (options.merge && store.has(fullPath)) {
          store.set(fullPath, { ...store.get(fullPath), ...clean });
        } else {
          store.set(fullPath, clean);
        }
      },
      async delete() {
        store.delete(fullPath);
      },
    };
  }

  function makeQuery(collectionPath, filters = []) {
    return {
      where(field, op, value) {
        return makeQuery(collectionPath, [...filters, { field, op, value }]);
      },
      async get() {
        const prefix = `${collectionPath}/`;
        const docs = [];
        for (const [docPath, data] of store.entries()) {
          if (!docPath.startsWith(prefix)) continue;
          const rest = docPath.slice(prefix.length);
          if (rest.includes('/')) continue;

          const matched = filters.every((f) => {
            if (f.op === '==') return data?.[f.field] === f.value;
            return false;
          });
          if (!matched) continue;

          docs.push({
            id: rest,
            exists: true,
            ref: makeDocRef(docPath),
            data: () => structuredClone(data),
          });
        }
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    };
  }

  return {
    _store: store,
    doc(fullPath) {
      return makeDocRef(fullPath);
    },
    collection(collectionPath) {
      return {
        doc(docId) {
          return makeDocRef(`${collectionPath}/${docId}`);
        },
        where(field, op, value) {
          return makeQuery(collectionPath, [{ field, op, value }]);
        },
        async get() {
          return makeQuery(collectionPath, []).get();
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, payload, opts) => {
          ref.set(payload, opts);
        },
        delete: (ref) => {
          ref.delete();
        },
      };
      return fn(tx);
    },
  };
}

function createMockRes() {
  const headers = {};
  const res = {
    statusCode: 200,
    headers,
    body: undefined,
    ended: false,
    status(code) {
      res.statusCode = code;
      return res;
    },
    setHeader(name, value) {
      headers[String(name).toLowerCase()] = value;
      return res;
    },
    set(name, value) {
      headers[String(name).toLowerCase()] = value;
      return res;
    },
    json(payload) {
      headers['content-type'] = 'application/json';
      res.body = payload;
      res.ended = true;
      return res;
    },
    send(payload) {
      res.body = payload;
      res.ended = true;
      return res;
    },
    end(payload) {
      if (payload !== undefined) res.body = payload;
      res.ended = true;
      return res;
    },
  };
  return res;
}

function buildSeedDb({
  enterpriseId = 'ent_acme_01',
  phoneDigits = '11999998888',
  authToken = 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
  lastUpdatedAt = '2026-12-23T12:00:00.000Z',
  appleEnabled = true,
  includeCard = true,
} = {}) {
  const docs = {
    'platformSecrets/wallet': {
      qrHmacSecret: HMAC_SECRET,
      apple: { ...SYNTHETIC_APPLE, enabled: appleEnabled },
      google: { enabled: false, issuerId: '' },
    },
    [`enterprises/${enterpriseId}`]: {
      name: 'Açaí da Vila',
      phone: '11988887777',
      onlineStore: {
        enabled: true,
        slug: 'acai-da-vila',
        storeName: 'Açaí da Vila',
        whatsapp: '11988887777',
        loyalty: {
          enabled: true,
          stampsGoal: 10,
          reaisPerPoint: 10,
          minOrderValue: 20,
          rewardType: 'discount_fixed',
          rewardValue: 15,
          rewardDescription: 'Açaí 300ml grátis',
          walletCardColor: '#00A76F',
        },
      },
    },
  };

  if (includeCard) {
    docs[`enterprises/${enterpriseId}/loyaltyCards/${phoneDigits}`] = {
      phoneDigits,
      customerName: 'Maria Silva',
      cardCode: 'FID-8K4P-2910',
      qrPayload: `FID1:${enterpriseId}:${phoneDigits}:FID-8K4P-2910:0123456789abcdef`,
      stampsCount: 4,
      pointsBalance: 120,
      completedCycles: 0,
      rewardsAvailable: 0,
      rewardsRedeemed: 0,
      totalOrdersCount: 4,
      totalEligibleSpent: 160,
      lastMessage: 'Você ganhou +1 selo!',
      lastUpdatedAt,
      appleSerialNumber: `${enterpriseId}_${phoneDigits}`,
      appleAuthTokenEnc: encryptSmallSecret(authToken, HMAC_SECRET),
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: lastUpdatedAt,
    };
  }

  return createMemoryDb(docs);
}

// ----------------------------------------------------------------------
// Unit tests: helpers
// ----------------------------------------------------------------------

test('parseSerialNumber handles simple enterpriseId and enterpriseId containing underscores', () => {
  assert.deepEqual(parseSerialNumber('ent123_11999998888'), {
    enterpriseId: 'ent123',
    phoneDigits: '11999998888',
  });
  assert.deepEqual(parseSerialNumber('ent_with_many_underscores_21987654321'), {
    enterpriseId: 'ent_with_many_underscores',
    phoneDigits: '21987654321',
  });
  assert.equal(parseSerialNumber('invalid-no-underscore'), null);
  assert.equal(parseSerialNumber('_11999998888'), null);
  assert.equal(parseSerialNumber('ent123_'), null);
  assert.equal(parseSerialNumber('ent123_notdigits'), null);
  assert.equal(parseSerialNumber(''), null);
  assert.equal(parseSerialNumber(null), null);
});

test('extractApplePassAuthToken parses ApplePass header case-insensitively', () => {
  assert.equal(extractApplePassAuthToken('ApplePass secretToken123456'), 'secretToken123456');
  assert.equal(extractApplePassAuthToken('applepass   abc123def456  '), 'abc123def456');
  assert.equal(extractApplePassAuthToken('APPLEPASS xyz987'), 'xyz987');
  assert.equal(extractApplePassAuthToken('Bearer secretToken123456'), null);
  assert.equal(extractApplePassAuthToken('ApplePass '), null);
  assert.equal(extractApplePassAuthToken(''), null);
  assert.equal(extractApplePassAuthToken(undefined), null);
});

test('handleAppleWalletRoute returns false for unrelated paths', async () => {
  const db = buildSeedDb();
  const res = createMockRes();
  const handled = await handleAppleWalletRoute(
    { method: 'GET', headers: {}, query: {} },
    res,
    '/google/something',
    { db, baseUrl: BASE_URL }
  );
  assert.equal(handled, false);
});

// ----------------------------------------------------------------------
// Route 1: GET /passes/apple/:downloadToken.pkpass
// ----------------------------------------------------------------------

test('GET /passes/apple/:token.pkpass returns 200 with pkpass ZIP and required Safari headers', async () => {
  const db = buildSeedDb({ includeCard: false });
  const token = createAppleDownloadToken({
    enterpriseId: 'ent_acme_01',
    phoneDigits: '11999998888',
    hmacSecret: HMAC_SECRET,
  });

  const res = createMockRes();
  const handled = await handleAppleWalletRoute(
    { method: 'GET', headers: {}, query: {} },
    res,
    `/wallet/passes/apple/${token}.pkpass`,
    { db, baseUrl: BASE_URL }
  );

  assert.equal(handled, true);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'application/vnd.apple.pkpass');
  assert.equal(
    res.headers['content-disposition'],
    'attachment; filename="fidelidade-acai-da-vila.pkpass"'
  );
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.ok(Buffer.isBuffer(res.body));
  // PKZIP local file header magic bytes: PK\x03\x04
  assert.deepEqual(res.body.subarray(0, 4), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
});

test('GET /passes/apple/:token.pkpass returns 401 for expired or tampered token', async () => {
  const db = buildSeedDb();
  const expiredToken = createAppleDownloadToken({
    enterpriseId: 'ent_acme_01',
    phoneDigits: '11999998888',
    hmacSecret: HMAC_SECRET,
    nowMs: Date.now() - 300_000,
    ttlMs: 120_000,
  });

  const res1 = createMockRes();
  await handleAppleWalletRoute(
    { method: 'GET', headers: {}, query: {} },
    res1,
    `/passes/apple/${expiredToken}.pkpass`,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(res1.statusCode, 401);

  const res2 = createMockRes();
  await handleAppleWalletRoute(
    { method: 'GET', headers: {}, query: {} },
    res2,
    '/passes/apple/tampered.token.pkpass',
    { db, baseUrl: BASE_URL }
  );
  assert.equal(res2.statusCode, 401);
});

test('GET /passes/apple/:token.pkpass returns 503 when Apple Wallet is disabled', async () => {
  const db = buildSeedDb({ appleEnabled: false });
  const token = createAppleDownloadToken({
    enterpriseId: 'ent_acme_01',
    phoneDigits: '11999998888',
    hmacSecret: HMAC_SECRET,
  });

  const res = createMockRes();
  await handleAppleWalletRoute(
    { method: 'GET', headers: {}, query: {} },
    res,
    `/passes/apple/${token}.pkpass`,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(res.statusCode, 503);
});

// ----------------------------------------------------------------------
// Route 2: POST /apple/v1/devices/:deviceId/registrations/:passTypeId/:serial
// ----------------------------------------------------------------------

test('POST registrations returns 401 without auth or with wrong token, 201 on first register, 200 on re-register', async () => {
  const authToken = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const db = buildSeedDb({ authToken });
  const serial = 'ent_acme_01_11999998888';
  const path = `/apple/v1/devices/dev-iphone-1/registrations/${PASS_TYPE_ID}/${serial}`;

  // Missing Authorization -> 401
  const resNoAuth = createMockRes();
  await handleAppleWalletRoute(
    { method: 'POST', headers: {}, body: { pushToken: 'push-aaa' } },
    resNoAuth,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resNoAuth.statusCode, 401);

  // Wrong token -> 401
  const resBadAuth = createMockRes();
  await handleAppleWalletRoute(
    {
      method: 'POST',
      headers: { authorization: 'ApplePass wrong-token-0000000000' },
      body: { pushToken: 'push-aaa' },
    },
    resBadAuth,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resBadAuth.statusCode, 401);

  // First registration -> 201
  const resFirst = createMockRes();
  await handleAppleWalletRoute(
    {
      method: 'POST',
      headers: { authorization: `ApplePass ${authToken}` },
      body: { pushToken: 'push-token-v1' },
    },
    resFirst,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resFirst.statusCode, 201);

  const regKey = `walletPassRegistrations/${encodeURIComponent('dev-iphone-1')}_${encodeURIComponent(serial)}`;
  assert.equal(db._store.get(regKey)?.pushToken, 'push-token-v1');
  assert.equal(db._store.get(regKey)?.enterpriseId, 'ent_acme_01');
  assert.equal(db._store.get(regKey)?.phoneDigits, '11999998888');

  // Re-registration with updated pushToken -> 200
  const resSecond = createMockRes();
  await handleAppleWalletRoute(
    {
      method: 'POST',
      headers: { authorization: `ApplePass ${authToken}` },
      body: { pushToken: 'push-token-v2' },
    },
    resSecond,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resSecond.statusCode, 200);
  assert.equal(db._store.get(regKey)?.pushToken, 'push-token-v2');
});

// ----------------------------------------------------------------------
// Route 4: GET /apple/v1/devices/:deviceId/registrations/:passTypeId
// ----------------------------------------------------------------------

test('GET registrations lists updated serials (200) and returns 204 when passesUpdatedSince is newer', async () => {
  const updatedIso = '2026-12-23T12:00:00.000Z';
  const updatedMs = Date.parse(updatedIso);
  const db = buildSeedDb({ lastUpdatedAt: updatedIso });
  const serial = 'ent_acme_01_11999998888';

  const regKey = `walletPassRegistrations/${encodeURIComponent('dev-iphone-1')}_${encodeURIComponent(serial)}`;
  db._store.set(regKey, {
    deviceLibraryIdentifier: 'dev-iphone-1',
    passTypeIdentifier: PASS_TYPE_ID,
    serialNumber: serial,
    pushToken: 'push-xyz',
    enterpriseId: 'ent_acme_01',
    phoneDigits: '11999998888',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  });

  // No Authorization header (Apple spec) & no passesUpdatedSince -> 200
  const resAll = createMockRes();
  await handleAppleWalletRoute(
    { method: 'GET', headers: {}, query: {} },
    resAll,
    `/wallet/apple/v1/devices/dev-iphone-1/registrations/${PASS_TYPE_ID}`,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resAll.statusCode, 200);
  assert.deepEqual(resAll.body, {
    lastUpdated: String(updatedMs),
    serialNumbers: [serial],
  });

  // passesUpdatedSince older than card update -> 200
  const resOlder = createMockRes();
  await handleAppleWalletRoute(
    { method: 'GET', headers: {}, query: { passesUpdatedSince: String(updatedMs - 10_000) } },
    resOlder,
    `/apple/v1/devices/dev-iphone-1/registrations/${PASS_TYPE_ID}`,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resOlder.statusCode, 200);
  assert.deepEqual(resOlder.body.serialNumbers, [serial]);

  // passesUpdatedSince equal or newer -> 204
  const resNewer = createMockRes();
  await handleAppleWalletRoute(
    { method: 'GET', headers: {}, query: { passesUpdatedSince: String(updatedMs + 5_000) } },
    resNewer,
    `/apple/v1/devices/dev-iphone-1/registrations/${PASS_TYPE_ID}`,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resNewer.statusCode, 204);
});

// ----------------------------------------------------------------------
// Route 5: GET /apple/v1/passes/:passTypeId/:serial
// ----------------------------------------------------------------------

test('GET /apple/v1/passes/:passTypeId/:serial enforces auth, returns 200 with Last-Modified, and 304 on If-Modified-Since', async () => {
  const authToken = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const updatedIso = '2026-12-23T15:30:45.500Z';
  const db = buildSeedDb({ authToken, lastUpdatedAt: updatedIso });
  const serial = 'ent_acme_01_11999998888';
  const path = `/apple/v1/passes/${PASS_TYPE_ID}/${serial}`;

  // Bad auth -> 401
  const resBad = createMockRes();
  await handleAppleWalletRoute(
    { method: 'GET', headers: { authorization: 'ApplePass invalid' } },
    resBad,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resBad.statusCode, 401);

  // Valid auth -> 200 with Last-Modified + pkpass ZIP
  const resOk = createMockRes();
  await handleAppleWalletRoute(
    { method: 'GET', headers: { authorization: `ApplePass ${authToken}` } },
    resOk,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.headers['content-type'], 'application/vnd.apple.pkpass');
  assert.equal(resOk.headers['last-modified'], new Date(updatedIso).toUTCString());
  assert.equal(resOk.headers['cache-control'], 'no-cache');
  assert.ok(Buffer.isBuffer(resOk.body));
  assert.deepEqual(resOk.body.subarray(0, 4), Buffer.from([0x50, 0x4b, 0x03, 0x04]));

  // If-Modified-Since equal (same second, ignoring ms) -> 304
  const res304 = createMockRes();
  await handleAppleWalletRoute(
    {
      method: 'GET',
      headers: {
        authorization: `ApplePass ${authToken}`,
        'if-modified-since': new Date(updatedIso).toUTCString(),
      },
    },
    res304,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(res304.statusCode, 304);
});

// ----------------------------------------------------------------------
// Route 3: DELETE /apple/v1/devices/:deviceId/registrations/:passTypeId/:serial
// ----------------------------------------------------------------------

test('DELETE registrations returns 401 on bad auth and 200 removing the registration doc', async () => {
  const authToken = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const db = buildSeedDb({ authToken });
  const serial = 'ent_acme_01_11999998888';
  const path = `/apple/v1/devices/dev-iphone-1/registrations/${PASS_TYPE_ID}/${serial}`;
  const regKey = `walletPassRegistrations/${encodeURIComponent('dev-iphone-1')}_${encodeURIComponent(serial)}`;

  db._store.set(regKey, {
    deviceLibraryIdentifier: 'dev-iphone-1',
    passTypeIdentifier: PASS_TYPE_ID,
    serialNumber: serial,
    pushToken: 'push-to-delete',
    enterpriseId: 'ent_acme_01',
    phoneDigits: '11999998888',
  });

  // Bad auth -> 401 and doc remains
  const resBad = createMockRes();
  await handleAppleWalletRoute(
    { method: 'DELETE', headers: { authorization: 'ApplePass bad-token' } },
    resBad,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resBad.statusCode, 401);
  assert.equal(db._store.has(regKey), true);

  // Valid auth -> 200 and doc removed
  const resOk = createMockRes();
  await handleAppleWalletRoute(
    { method: 'DELETE', headers: { authorization: `ApplePass ${authToken}` } },
    resOk,
    path,
    { db, baseUrl: BASE_URL }
  );
  assert.equal(resOk.statusCode, 200);
  assert.equal(db._store.has(regKey), false);
});

// ----------------------------------------------------------------------
// Route 6: POST /apple/v1/log
// ----------------------------------------------------------------------

test('POST /apple/v1/log logs safely and returns 200', async () => {
  const db = buildSeedDb();
  const res = createMockRes();
  const handled = await handleAppleWalletRoute(
    {
      method: 'POST',
      headers: {},
      body: { logs: ['Pass update failed: test diagnostic message'] },
    },
    res,
    '/apple/v1/log',
    { db, baseUrl: BASE_URL }
  );
  assert.equal(handled, true);
  assert.equal(res.statusCode, 200);
});
