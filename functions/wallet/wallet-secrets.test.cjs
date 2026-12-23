const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const forge = require('node-forge');

const {
  WALLET_SECRETS_DOC_PATH,
  encryptSmallSecret,
  decryptSmallSecret,
  parseAppleP12Credentials,
  validateGoogleServiceAccountJson,
  loadPlatformWalletSecrets,
  maskWalletSecretsForClient,
  createWalletSecretsHandlers,
} = require('./wallet-secrets');

// ----------------------------------------------------------------------
// Test fixtures & in-memory Firestore mock
// ----------------------------------------------------------------------

function createSyntheticP12({
  password = 'test-p12-password',
  commonName = 'Pass Type ID: pass.br.com.example.loyalty',
  organizationalUnit = 'TEAM123456',
  validDaysFromNow = 365,
} = {}) {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 60_000);
  cert.validity.notAfter = new Date(now.getTime() + validDaysFromNow * 24 * 60 * 60 * 1000);

  const attrs = [
    { name: 'commonName', value: commonName },
    { name: 'organizationalUnitName', value: organizationalUnit },
    { name: 'organizationName', value: 'Example Org' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
    algorithm: '3des',
  });
  const p12Der = forge.asn1.toDer(p12Asn1).getBytes();
  const p12Base64 = forge.util.encode64(p12Der);
  const certPem = forge.pki.certificateToPem(cert);

  return { p12Base64, password, certPem, commonName, organizationalUnit };
}

function createSyntheticGoogleServiceAccount() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  return {
    type: 'service_account',
    project_id: 'erp-wallet-test',
    client_email: 'wallet-issuer@erp-wallet-test.iam.gserviceaccount.com',
    private_key: privateKey,
  };
}

function createMemoryDb(initialDocs = {}) {
  const store = new Map();
  for (const [path, data] of Object.entries(initialDocs)) {
    store.set(path, structuredClone(data));
  }

  function makeDocRef(fullPath) {
    return {
      path: fullPath,
      async get() {
        const exists = store.has(fullPath);
        const data = exists ? structuredClone(store.get(fullPath)) : undefined;
        return {
          exists,
          id: fullPath.split('/').pop(),
          data: () => data,
        };
      },
      async set(payload, options = {}) {
        const clean = structuredClone(payload);
        if (options.merge && store.has(fullPath)) {
          const prev = store.get(fullPath);
          store.set(fullPath, deepMerge(prev, clean));
        } else {
          store.set(fullPath, clean);
        }
      },
    };
  }

  return {
    _store: store,
    doc(fullPath) {
      return makeDocRef(fullPath);
    },
    collection(colName) {
      return {
        doc(docId) {
          return makeDocRef(`${colName}/${docId}`);
        },
      };
    },
  };
}

function deepMerge(target, source) {
  const out = { ...target };
  for (const [k, v] of Object.entries(source)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

// ----------------------------------------------------------------------
// Tests
// ----------------------------------------------------------------------

test('WALLET_SECRETS_DOC_PATH points to platformSecrets/wallet', () => {
  assert.equal(WALLET_SECRETS_DOC_PATH, 'platformSecrets/wallet');
});

test('encryptSmallSecret / decryptSmallSecret round-trip and reject tampering', () => {
  const keyHex = crypto.randomBytes(32).toString('hex');
  const otherKeyHex = crypto.randomBytes(32).toString('hex');
  const plaintext = 'apple-pass-auth-token-9f8e7d6c5b4a';

  const blob = encryptSmallSecret(plaintext, keyHex);
  assert.equal(typeof blob, 'string');
  const parts = blob.split(':');
  assert.equal(parts.length, 4);
  assert.equal(parts[0], 'v1');

  // Round-trip succeeds
  assert.equal(decryptSmallSecret(blob, keyHex), plaintext);

  // Wrong key fails
  assert.throws(() => decryptSmallSecret(blob, otherKeyHex), /decrypt|auth|tamper|invalid/i);

  // Altered authTag fails
  const badTagParts = [...parts];
  const tagBuf = Buffer.from(badTagParts[2], 'base64');
  tagBuf[0] ^= 0xff;
  badTagParts[2] = tagBuf.toString('base64');
  assert.throws(() => decryptSmallSecret(badTagParts.join(':'), keyHex), /decrypt|auth|tamper|invalid/i);

  // Altered ciphertext fails
  const badCipherParts = [...parts];
  const cipherBuf = Buffer.from(badCipherParts[3], 'base64');
  cipherBuf[0] ^= 0xff;
  badCipherParts[3] = cipherBuf.toString('base64');
  assert.throws(() => decryptSmallSecret(badCipherParts.join(':'), keyHex), /decrypt|auth|tamper|invalid/i);

  // Malformed format fails
  assert.throws(() => decryptSmallSecret('v2:abc:def:ghi', keyHex), /format|version/i);
  assert.throws(() => decryptSmallSecret('not-a-valid-blob', keyHex), /format/i);
});

test('parseAppleP12Credentials extracts certPem, keyPem, subjectCn, validToIso and teamIdHint', () => {
  const fixture = createSyntheticP12({
    password: 'super-secret-pass',
    commonName: 'Pass Type ID: pass.br.com.acai.loyalty',
    organizationalUnit: 'AB12CD34EF',
  });

  const parsed = parseAppleP12Credentials(fixture.p12Base64, fixture.password);
  assert.match(parsed.certPem, /-----BEGIN CERTIFICATE-----/);
  assert.match(parsed.keyPem, /-----BEGIN (RSA )?PRIVATE KEY-----/);
  assert.equal(parsed.subjectCn, 'Pass Type ID: pass.br.com.acai.loyalty');
  assert.equal(parsed.teamIdHint, 'AB12CD34EF');
  assert.ok(Date.parse(parsed.validToIso) > Date.now());
});

test('parseAppleP12Credentials fails cleanly with wrong password or corrupted p12', () => {
  const fixture = createSyntheticP12({ password: 'correct-password' });

  assert.throws(
    () => parseAppleP12Credentials(fixture.p12Base64, 'wrong-password'),
    /p12|password|pkcs#12|mac|inválid/i
  );

  assert.throws(
    () => parseAppleP12Credentials('not-valid-der-base64!!!', 'correct-password'),
    /p12|asn\.?1|der|corrupt|inválid/i
  );
});

test('validateGoogleServiceAccountJson accepts JSON string or object and rejects invalid input', () => {
  const sa = createSyntheticGoogleServiceAccount();

  const fromString = validateGoogleServiceAccountJson(JSON.stringify(sa));
  assert.equal(fromString.clientEmail, sa.client_email);
  assert.equal(fromString.projectId, 'erp-wallet-test');
  assert.match(fromString.privateKeyPem, /-----BEGIN PRIVATE KEY-----/);

  const fromObj = validateGoogleServiceAccountJson(sa);
  assert.equal(fromObj.clientEmail, sa.client_email);
  assert.equal(fromObj.privateKeyPem, fromString.privateKeyPem);

  // Missing email
  assert.throws(
    () => validateGoogleServiceAccountJson({ ...sa, client_email: 'not-an-email' }),
    /client_email/i
  );

  // Invalid PEM
  assert.throws(
    () => validateGoogleServiceAccountJson({ ...sa, private_key: '-----BEGIN PRIVATE KEY-----\nbad\n-----END PRIVATE KEY-----' }),
    /private_key/i
  );

  // Missing BEGIN PRIVATE KEY
  assert.throws(
    () => validateGoogleServiceAccountJson({ ...sa, private_key: 'not-a-pem' }),
    /private_key/i
  );

  // Invalid JSON string
  assert.throws(() => validateGoogleServiceAccountJson('{invalid json'), /json/i);
});

test('maskWalletSecretsForClient never leaks secret fields', () => {
  const secrets = {
    qrHmacSecret: 'deadbeef'.repeat(8),
    apple: {
      enabled: true,
      passTypeIdentifier: 'pass.br.com.acai.loyalty',
      teamIdentifier: 'AB12CD34EF',
      organizationName: 'Super Acai',
      p12Base64: 'SECRET_P12_BASE64_PAYLOAD',
      p12Password: 'SECRET_P12_PASSWORD',
      wwdrCertPem: '-----BEGIN CERTIFICATE-----\nSECRET_WWDR\n-----END CERTIFICATE-----',
      certValidToIso: '2028-01-01T00:00:00.000Z',
      certSubjectCn: 'Pass Type ID: pass.br.com.acai.loyalty',
      updatedAt: '2026-12-23T12:00:00.000Z',
    },
    google: {
      enabled: true,
      issuerId: '3388000000022222222',
      serviceAccountEmail: 'wallet@proj.iam.gserviceaccount.com',
      serviceAccountPrivateKeyPem: '-----BEGIN PRIVATE KEY-----\nSECRET_GOOGLE_KEY\n-----END PRIVATE KEY-----',
      serviceAccountPrivateKey: '-----BEGIN PRIVATE KEY-----\nSECRET_GOOGLE_KEY\n-----END PRIVATE KEY-----',
      updatedAt: '2026-12-23T12:05:00.000Z',
    },
  };

  const masked = maskWalletSecretsForClient(secrets);

  assert.equal(masked.qrHmacSecret, undefined);
  assert.equal(masked.apple.p12Base64, undefined);
  assert.equal(masked.apple.p12Password, undefined);
  assert.equal(masked.apple.wwdrCertPem, undefined);
  assert.equal(masked.google.serviceAccountPrivateKey, undefined);
  assert.equal(masked.google.serviceAccountPrivateKeyPem, undefined);

  assert.equal(masked.apple.enabled, true);
  assert.equal(masked.apple.passTypeIdentifier, 'pass.br.com.acai.loyalty');
  assert.equal(masked.apple.teamIdentifier, 'AB12CD34EF');
  assert.equal(masked.apple.organizationName, 'Super Acai');
  assert.equal(masked.apple.hasP12, true);
  assert.equal(masked.apple.hasWwdr, true);
  assert.equal(masked.apple.certValidToIso, '2028-01-01T00:00:00.000Z');
  assert.equal(masked.apple.certSubjectCn, 'Pass Type ID: pass.br.com.acai.loyalty');

  assert.equal(masked.google.enabled, true);
  assert.equal(masked.google.issuerId, '3388000000022222222');
  assert.equal(masked.google.serviceAccountEmail, 'wallet@proj.iam.gserviceaccount.com');
  assert.equal(masked.google.hasPrivateKey, true);

  const serialized = JSON.stringify(masked);
  assert.equal(serialized.includes('deadbeef'), false);
  assert.equal(serialized.includes('SECRET_P12_BASE64_PAYLOAD'), false);
  assert.equal(serialized.includes('SECRET_P12_PASSWORD'), false);
  assert.equal(serialized.includes('SECRET_WWDR'), false);
  assert.equal(serialized.includes('SECRET_GOOGLE_KEY'), false);
});

test('loadPlatformWalletSecrets auto-generates and persists qrHmacSecret on empty store and preserves it', async () => {
  const db = createMemoryDb();

  const first = await loadPlatformWalletSecrets(db);
  assert.match(first.qrHmacSecret, /^[a-f0-9]{64}$/);
  assert.equal(first.apple.enabled, false);
  assert.equal(first.google.enabled, false);

  // Persisted to platformSecrets/wallet
  const storedDoc = db._store.get('platformSecrets/wallet');
  assert.equal(storedDoc.qrHmacSecret, first.qrHmacSecret);

  // Subsequent read returns the exact same secret
  const second = await loadPlatformWalletSecrets(db);
  assert.equal(second.qrHmacSecret, first.qrHmacSecret);
});

test('admin handlers enforce platformAdmin, preserve secrets on partial update, and validate credentials', async () => {
  const db = createMemoryDb();
  const handlers = createWalletSecretsHandlers(() => db);
  const p12Fixture = createSyntheticP12({
    password: 'p12-pass-123',
    commonName: 'Pass Type ID: pass.br.com.demo.loyalty',
    organizationalUnit: 'TEAM999888',
  });
  const wwdrFixture = createSyntheticP12({
    password: 'wwdr',
    commonName: 'Apple Worldwide Developer Relations Certification Authority',
  });
  const googleSa = createSyntheticGoogleServiceAccount();

  // Reject unauthenticated
  await assert.rejects(
    () => handlers.getPlatformWalletSecretsStatus({ auth: null, data: {} }),
    (err) => err.code === 'unauthenticated'
  );

  // Reject non-platformAdmin
  await assert.rejects(
    () => handlers.savePlatformWalletSecrets({
      auth: { uid: 'u1', token: { enterpriseId: 'ent-1', role: 'admin' } },
      data: {},
    }),
    (err) => err.code === 'permission-denied'
  );

  const adminAuth = { uid: 'plat-1', token: { platformAdmin: true } };

  // Save Apple + Google credentials
  const saveRes = await handlers.savePlatformWalletSecrets({
    auth: adminAuth,
    data: {
      apple: {
        enabled: true,
        passTypeIdentifier: 'pass.br.com.demo.loyalty',
        teamIdentifier: 'TEAM999888',
        organizationName: 'Demo ERP',
        p12Base64: p12Fixture.p12Base64,
        p12Password: p12Fixture.password,
        wwdrCertPem: wwdrFixture.certPem,
      },
      google: {
        enabled: true,
        issuerId: '3388000000011111111',
        serviceAccountJson: JSON.stringify(googleSa),
      },
    },
  });

  assert.equal(saveRes.ok, true);
  assert.equal(saveRes.status.apple.hasP12, true);
  assert.equal(saveRes.status.apple.hasWwdr, true);
  assert.equal(saveRes.status.apple.certSubjectCn, 'Pass Type ID: pass.br.com.demo.loyalty');
  assert.equal(saveRes.status.google.hasPrivateKey, true);
  assert.equal(saveRes.status.google.serviceAccountEmail, googleSa.client_email);

  // Partial update on Apple passTypeIdentifier preserves existing p12Base64/p12Password/wwdrCertPem
  const partialRes = await handlers.savePlatformWalletSecrets({
    auth: adminAuth,
    data: {
      apple: {
        passTypeIdentifier: 'pass.br.com.demo.v2',
      },
    },
  });

  assert.equal(partialRes.ok, true);
  assert.equal(partialRes.status.apple.passTypeIdentifier, 'pass.br.com.demo.v2');
  assert.equal(partialRes.status.apple.hasP12, true);
  assert.equal(partialRes.status.apple.hasWwdr, true);
  assert.equal(partialRes.status.google.hasPrivateKey, true);

  // getPlatformWalletSecretsStatus returns masked status
  const status = await handlers.getPlatformWalletSecretsStatus({ auth: adminAuth, data: {} });
  assert.equal(status.apple.passTypeIdentifier, 'pass.br.com.demo.v2');
  assert.equal(status.apple.p12Base64, undefined);
  assert.equal(status.qrHmacSecret, undefined);

  // testPlatformWalletSecrets verifies both Apple and Google
  const testRes = await handlers.testPlatformWalletSecrets({ auth: adminAuth, data: {} });
  assert.equal(testRes.apple.ok, true);
  assert.ok(Date.parse(testRes.apple.validToIso) > Date.now());
  assert.equal(testRes.google.ok, true);

  // Rejects invalid .p12 password on save with invalid-argument
  await assert.rejects(
    () => handlers.savePlatformWalletSecrets({
      auth: adminAuth,
      data: {
        apple: {
          p12Base64: p12Fixture.p12Base64,
          p12Password: 'wrong-pass',
        },
      },
    }),
    (err) => err.code === 'invalid-argument'
  );
});

test('testPlatformWalletSecrets detects expired Apple .p12 certificate', async () => {
  const expiredP12 = createSyntheticP12({
    password: 'expired-pass',
    validDaysFromNow: -5,
  });
  const wwdrFixture = createSyntheticP12({ password: 'wwdr', validDaysFromNow: 365 });

  const db = createMemoryDb({
    'platformSecrets/wallet': {
      qrHmacSecret: 'a'.repeat(64),
      apple: {
        enabled: true,
        p12Base64: expiredP12.p12Base64,
        p12Password: expiredP12.password,
        wwdrCertPem: wwdrFixture.certPem,
      },
    },
  });
  const handlers = createWalletSecretsHandlers(() => db);
  const adminAuth = { uid: 'plat-1', token: { platformAdmin: true } };

  const res = await handlers.testPlatformWalletSecrets({
    auth: adminAuth,
    data: { provider: 'apple' },
  });
  assert.equal(res.apple.ok, false);
  assert.match(res.apple.detail, /expired/i);
  assert.equal(res.google, undefined);
});
