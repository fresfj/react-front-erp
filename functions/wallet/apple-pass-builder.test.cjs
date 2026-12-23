const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const forge = require('node-forge');

const {
  FALLBACK_ICON_PNG_29,
  FALLBACK_ICON_PNG_58,
  buildZipBuffer,
  fetchPngOrFallback,
  hexToAppleRgb,
  buildApplePassJson,
  buildManifestJson,
  signManifestPkcs7,
  buildSignedPkpassBuffer,
} = require('./apple-pass-builder');

const {
  createAppleDownloadToken,
  verifyAppleDownloadToken,
  ensureAppleCardAuthToken,
  pushApplePassUpdatesForCard,
} = require('./apple-wallet-provider');

const { encryptSmallSecret, decryptSmallSecret } = require('./wallet-secrets');

// ----------------------------------------------------------------------
// Synthetic certificates & in-memory Firestore helpers
// ----------------------------------------------------------------------

function createSyntheticAppleCertBundle({
  password = 'wallet-p12-secret',
  passTypeIdentifier = 'pass.br.com.example.loyalty',
  teamIdentifier = 'TEAM987654',
} = {}) {
  const now = new Date();
  const notBefore = new Date(now.getTime() - 60_000);
  const notAfter = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  // Synthetic WWDR intermediate CA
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

  // Synthetic Pass Type ID signing certificate signed by WWDR
  const passKeys = forge.pki.rsa.generateKeyPair(1024);
  const passCert = forge.pki.createCertificate();
  passCert.publicKey = passKeys.publicKey;
  passCert.serialNumber = '02';
  passCert.validity.notBefore = notBefore;
  passCert.validity.notAfter = notAfter;
  const passAttrs = [
    { name: 'commonName', value: `Pass Type ID: ${passTypeIdentifier}` },
    { name: 'organizationalUnitName', value: teamIdentifier },
    { name: 'organizationName', value: 'ERP Minimals Test' },
  ];
  passCert.setSubject(passAttrs);
  passCert.setIssuer(wwdrAttrs);
  passCert.sign(wwdrKeys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(passKeys.privateKey, [passCert], password, {
    algorithm: '3des',
  });
  const p12Base64 = forge.util.encode64(forge.asn1.toDer(p12Asn1).getBytes());

  return {
    passTypeIdentifier,
    teamIdentifier,
    p12Base64,
    p12Password: password,
    wwdrCertPem,
    certPem: forge.pki.certificateToPem(passCert),
    keyPem: forge.pki.privateKeyToPem(passKeys.privateKey),
  };
}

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

  function makeQuery(colPath, filters = []) {
    return {
      where(field, op, value) {
        return makeQuery(colPath, [...filters, { field, op, value }]);
      },
      async get() {
        const prefix = `${colPath}/`;
        const docs = [];
        for (const [docPath, data] of store.entries()) {
          if (!docPath.startsWith(prefix)) continue;
          const rest = docPath.slice(prefix.length);
          if (rest.includes('/')) continue;
          const matches = filters.every(({ field, op, value }) => {
            if (op === '==') return data[field] === value;
            return false;
          });
          if (matches) {
            docs.push({
              id: rest,
              ref: makeDocRef(docPath),
              exists: true,
              data: () => structuredClone(data),
            });
          }
        }
        return { docs, empty: docs.length === 0, size: docs.length };
      },
      doc(docId) {
        return makeDocRef(`${colPath}/${docId}`);
      },
    };
  }

  return {
    _store: store,
    doc(fullPath) {
      return makeDocRef(fullPath);
    },
    collection(colPath) {
      return makeQuery(colPath, []);
    },
  };
}

function inspectZipWithPython(zipBuffer) {
  const script = `
import base64, hashlib, json, sys, zipfile, io
raw = base64.b64decode(sys.stdin.read())
with zipfile.ZipFile(io.BytesIO(raw), 'r') as zf:
    bad = zf.testzip()
    files = {}
    for name in zf.namelist():
        data = zf.read(name)
        files[name] = {
            'sha1': hashlib.sha1(data).hexdigest(),
            'size': len(data),
            'b64': base64.b64encode(data).decode('ascii'),
        }
print(json.dumps({'bad': bad, 'names': list(files.keys()), 'files': files}))
`;
  const stdout = execFileSync('python3', ['-c', script], {
    input: zipBuffer.toString('base64'),
    encoding: 'utf8',
  });
  return JSON.parse(stdout);
}

// ----------------------------------------------------------------------
// Tests: hexToAppleRgb
// ----------------------------------------------------------------------

test('hexToAppleRgb converts #00A76F and picks light vs dark contrast via YIQ', () => {
  const brand = hexToAppleRgb('#00A76F');
  assert.equal(brand.backgroundColor, 'rgb(0, 167, 111)');
  assert.equal(brand.foregroundColor, 'rgb(255, 255, 255)');
  assert.match(brand.labelColor, /^rgb\(\d+, \d+, \d+\)$/);

  const light = hexToAppleRgb('#F4F6F8');
  assert.equal(light.backgroundColor, 'rgb(244, 246, 248)');
  assert.equal(light.foregroundColor, 'rgb(22, 28, 36)');
  assert.match(light.labelColor, /^rgb\(\d+, \d+, \d+\)$/);

  const dark = hexToAppleRgb('#161C24');
  assert.equal(dark.backgroundColor, 'rgb(22, 28, 36)');
  assert.equal(dark.foregroundColor, 'rgb(255, 255, 255)');
});

// ----------------------------------------------------------------------
// Tests: buildApplePassJson
// ----------------------------------------------------------------------

test('buildApplePassJson renders storeCard fields, reward vs points, changeMessage, QR and geofence', () => {
  const baseParams = {
    card: {
      phoneDigits: '11999998888',
      customerName: 'Maria Silva',
      cardCode: 'FID-8K4P-2910',
      stampsCount: 7,
      pointsBalance: 350,
      rewardsAvailable: 0,
      lastMessage: 'Você ganhou +1 selo na Loja Açaí!',
    },
    store: {
      storeName: 'Loja Açaí',
      slug: 'loja-acai',
      whatsappNumber: '5511999998888',
      deliveryArea: {
        originLat: -1.4558,
        originLng: -48.5044,
      },
    },
    enterprise: { id: 'ent_1', name: 'Açaí Ltda' },
    loyaltyConfig: {
      stampsGoal: 10,
      minOrderValue: 25,
      rewardDescription: 'Açaí 500ml grátis',
      walletCardColor: '#00A76F',
      walletProximityMessage: 'Você está perto da Loja Açaí!',
    },
    appleConfig: {
      passTypeIdentifier: 'pass.br.com.example.loyalty',
      teamIdentifier: 'TEAM987654',
      organizationName: 'Plataforma ERP',
    },
    baseUrl: 'https://loja.example.com/',
    authToken: '0123456789abcdef0123456789abcdef',
    qrPayload: 'FID1:ent_1:11999998888:FID-8K4P-2910:abcdef0123456789',
  };

  const passNoReward = buildApplePassJson(baseParams);
  assert.equal(passNoReward.formatVersion, 1);
  assert.equal(passNoReward.passTypeIdentifier, 'pass.br.com.example.loyalty');
  assert.equal(passNoReward.teamIdentifier, 'TEAM987654');
  assert.equal(passNoReward.serialNumber, 'ent_1_11999998888');
  assert.equal(passNoReward.webServiceURL, 'https://loja.example.com/wallet/apple');
  assert.equal(passNoReward.authenticationToken, baseParams.authToken);
  assert.equal(passNoReward.backgroundColor, 'rgb(0, 167, 111)');
  assert.equal(passNoReward.foregroundColor, 'rgb(255, 255, 255)');
  assert.equal(passNoReward.logoText, 'Loja Açaí');

  // Barcodes (legacy + modern)
  assert.equal(passNoReward.barcode.format, 'PKBarcodeFormatQR');
  assert.equal(passNoReward.barcode.message, baseParams.qrPayload);
  assert.equal(passNoReward.barcodes.length, 1);
  assert.equal(passNoReward.barcodes[0].format, 'PKBarcodeFormatQR');
  assert.equal(passNoReward.barcodes[0].altText, 'FID-8K4P-2910');

  // Geofence present
  assert.equal(passNoReward.locations.length, 1);
  assert.equal(passNoReward.locations[0].latitude, -1.4558);
  assert.equal(passNoReward.locations[0].longitude, -48.5044);
  assert.equal(passNoReward.locations[0].relevantText, 'Você está perto da Loja Açaí!');

  // storeCard fields without reward
  assert.equal(passNoReward.storeCard.headerFields[0].value, '7/10');
  assert.equal(passNoReward.storeCard.primaryFields[0].key, 'points');
  assert.equal(passNoReward.storeCard.primaryFields[0].value, '350 pts');
  assert.equal(passNoReward.storeCard.secondaryFields[0].value, 'Maria Silva');
  assert.equal(passNoReward.storeCard.secondaryFields[1].value, 'FID-8K4P-2910');
  assert.equal(passNoReward.storeCard.auxiliaryFields.length, 1);
  assert.equal(passNoReward.storeCard.auxiliaryFields[0].changeMessage, '%@');
  assert.ok(
    passNoReward.storeCard.backFields.some((f) =>
      String(f.value).includes('https://loja.example.com/p/loja-acai?utm_source=apple_wallet')
    )
  );

  // With reward available & no coordinates (locations omitted)
  const passWithReward = buildApplePassJson({
    ...baseParams,
    card: {
      ...baseParams.card,
      rewardsAvailable: 2,
      lastMessage: '',
    },
    store: {
      storeName: 'Loja Açaí',
      slug: 'loja-acai',
    },
  });

  assert.equal(passWithReward.storeCard.primaryFields[0].key, 'reward');
  assert.equal(passWithReward.storeCard.primaryFields[0].label, 'RECOMPENSA DISPONÍVEL');
  assert.equal(passWithReward.storeCard.primaryFields[0].value, '2x Açaí 500ml grátis');
  assert.deepEqual(passWithReward.storeCard.auxiliaryFields, []);
  assert.equal('locations' in passWithReward, false);
});

// ----------------------------------------------------------------------
// Tests: Fallback PNGs & fetchPngOrFallback
// ----------------------------------------------------------------------

test('fallback icon PNGs have valid PNG magic bytes and fetchPngOrFallback handles errors safely', async () => {
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(FALLBACK_ICON_PNG_29.subarray(0, 8).equals(pngMagic));
  assert.ok(FALLBACK_ICON_PNG_58.subarray(0, 8).equals(pngMagic));

  // Non-PNG response falls back safely
  const nonPng = await fetchPngOrFallback('https://cdn.example.com/logo.webp', {
    fetchImpl: async () => ({
      ok: true,
      headers: { get: () => 'image/webp' },
      arrayBuffer: async () => Buffer.from('RIFF....WEBP'),
    }),
  });
  assert.equal(nonPng, null);

  // Valid PNG response returns Buffer
  const validPng = await fetchPngOrFallback('https://cdn.example.com/logo.png', {
    fetchImpl: async () => ({
      ok: true,
      headers: { get: () => 'image/png' },
      arrayBuffer: async () => FALLBACK_ICON_PNG_58,
    }),
  });
  assert.ok(Buffer.isBuffer(validPng));
  assert.ok(validPng.equals(FALLBACK_ICON_PNG_58));
});

// ----------------------------------------------------------------------
// Tests: Signed .pkpass ZIP + manifest SHA-1 + PKCS#7 signature
// ----------------------------------------------------------------------

test('buildSignedPkpassBuffer builds valid ZIP with exact manifest SHA-1 hashes and PKCS#7 signature', async () => {
  const bundle = createSyntheticAppleCertBundle();

  const pkpassBuf = await buildSignedPkpassBuffer({
    card: {
      phoneDigits: '11999998888',
      customerName: 'João Souza',
      cardCode: 'FID-ABCD-1234',
      stampsCount: 4,
      pointsBalance: 180,
      rewardsAvailable: 1,
      lastMessage: 'Você ganhou uma recompensa!',
    },
    store: {
      storeName: 'Café Central',
      slug: 'cafe-central',
      deliveryArea: { originLat: -23.5505, originLng: -46.6333 },
    },
    enterprise: { id: 'ent_cafe', name: 'Café Central Ltda' },
    loyaltyConfig: {
      stampsGoal: 10,
      minOrderValue: 20,
      rewardDescription: 'Café expresso grátis',
      walletCardColor: '#00A76F',
    },
    appleConfig: {
      passTypeIdentifier: bundle.passTypeIdentifier,
      teamIdentifier: bundle.teamIdentifier,
      organizationName: 'Café Central',
      p12Base64: bundle.p12Base64,
      p12Password: bundle.p12Password,
      wwdrCertPem: bundle.wwdrCertPem,
    },
    baseUrl: 'https://app.example.com',
    authToken: 'abcdef0123456789abcdef0123456789',
    qrPayload: 'FID1:ent_cafe:11999998888:FID-ABCD-1234:0123456789abcdef',
    logoPngBuffer: FALLBACK_ICON_PNG_58,
  });

  assert.ok(Buffer.isBuffer(pkpassBuf));
  // ZIP local file header magic PK\x03\x04
  assert.deepEqual(pkpassBuf.subarray(0, 4), Buffer.from([0x50, 0x4b, 0x03, 0x04]));

  // Verify ZIP integrity & extract via Python stdlib zipfile
  const inspected = inspectZipWithPython(pkpassBuf);
  assert.equal(inspected.bad, null, 'ZIP testzip() must return None');

  for (const requiredFile of ['pass.json', 'manifest.json', 'signature', 'icon.png', 'icon@2x.png', 'logo.png', 'logo@2x.png']) {
    assert.ok(inspected.files[requiredFile], `Expected ${requiredFile} in .pkpass archive`);
  }

  // Verify every entry in manifest.json matches exact SHA-1 of extracted ZIP bytes
  const manifestJson = JSON.parse(
    Buffer.from(inspected.files['manifest.json'].b64, 'base64').toString('utf8')
  );
  for (const [fileName, expectedSha1] of Object.entries(manifestJson)) {
    assert.ok(inspected.files[fileName], `Manifest entry ${fileName} must exist in ZIP`);
    assert.equal(
      inspected.files[fileName].sha1,
      expectedSha1,
      `SHA-1 mismatch for ${fileName}`
    );
  }
  assert.equal('manifest.json' in manifestJson, false);
  assert.equal('signature' in manifestJson, false);

  // Verify pass.json parses cleanly
  const extractedPass = JSON.parse(
    Buffer.from(inspected.files['pass.json'].b64, 'base64').toString('utf8')
  );
  assert.equal(extractedPass.serialNumber, 'ent_cafe_11999998888');

  // Verify PKCS#7 DER signature parses cleanly with node-forge and includes signer + WWDR certs
  const sigBytes = Buffer.from(inspected.files.signature.b64, 'base64').toString('binary');
  const p7Asn1 = forge.asn1.fromDer(sigBytes);
  const p7 = forge.pkcs7.messageFromAsn1(p7Asn1);
  assert.ok(Array.isArray(p7.certificates));
  assert.equal(p7.certificates.length, 2, 'PKCS#7 should include signer cert + WWDR cert');
});

// ----------------------------------------------------------------------
// Tests: Download tokens (HMAC-SHA256, TTL, tamper)
// ----------------------------------------------------------------------

test('createAppleDownloadToken and verifyAppleDownloadToken handle valid, expired and tampered tokens', () => {
  const hmacSecret = 'a'.repeat(64);
  const nowMs = 1_700_000_000_000;

  const token = createAppleDownloadToken({
    enterpriseId: 'ent_1',
    phoneDigits: '11999998888',
    hmacSecret,
    nowMs,
    ttlMs: 120_000,
  });

  // Valid within TTL
  const ok = verifyAppleDownloadToken(token, hmacSecret, nowMs + 60_000);
  assert.deepEqual(ok, { ok: true, enterpriseId: 'ent_1', phoneDigits: '11999998888' });

  // Expired after TTL
  const expired = verifyAppleDownloadToken(token, hmacSecret, nowMs + 120_001);
  assert.equal(expired.ok, false);
  assert.equal(expired.reason, 'expired');

  // Tampered payload
  const [payloadB64, sigB64] = token.split('.');
  const tamperedPayload = Buffer.from(`ent_2|11999998888|${nowMs + 120_000}`, 'utf8').toString('base64url');
  const tampered = verifyAppleDownloadToken(`${tamperedPayload}.${sigB64}`, hmacSecret, nowMs + 1000);
  assert.equal(tampered.ok, false);

  // Wrong secret
  const wrongSecret = verifyAppleDownloadToken(token, 'b'.repeat(64), nowMs + 1000);
  assert.equal(wrongSecret.ok, false);
});

// ----------------------------------------------------------------------
// Tests: ensureAppleCardAuthToken & pushApplePassUpdatesForCard
// ----------------------------------------------------------------------

test('ensureAppleCardAuthToken generates, encrypts and reuses >=16 char auth token', async () => {
  const hmacSecret = 'c'.repeat(64);
  const db = createMemoryDb({
    'enterprises/ent_1/loyaltyCards/11999998888': {
      phoneDigits: '11999998888',
      cardCode: 'FID-1111-2222',
    },
  });

  const token1 = await ensureAppleCardAuthToken({
    db,
    enterpriseId: 'ent_1',
    phoneDigits: '11999998888',
    hmacSecret,
  });
  assert.ok(typeof token1 === 'string' && token1.length >= 16);

  const savedCard = db._store.get('enterprises/ent_1/loyaltyCards/11999998888');
  assert.equal(savedCard.appleSerialNumber, 'ent_1_11999998888');
  assert.ok(typeof savedCard.appleWalletIssuedAt === 'string' && savedCard.appleWalletIssuedAt.length > 0);
  assert.equal(savedCard.appleAuthTokenEnc, undefined);
  assert.equal(savedCard.appleAuthTokenHash, undefined);

  const savedSecret = db._store.get('enterprises/ent_1/secrets/wallet_11999998888');
  assert.ok(savedSecret);
  assert.equal(decryptSmallSecret(savedSecret.appleAuthTokenEnc, hmacSecret), token1);
  assert.ok(typeof savedSecret.appleAuthTokenHash === 'string' && savedSecret.appleAuthTokenHash.length === 64);

  // Subsequent call returns exact same plaintext token
  const token2 = await ensureAppleCardAuthToken({
    db,
    enterpriseId: 'ent_1',
    phoneDigits: '11999998888',
    hmacSecret,
  });
  assert.equal(token2, token1);
});

test('pushApplePassUpdatesForCard sends pushes and deletes stale 410 Unregistered registrations', async () => {
  const bundle = createSyntheticAppleCertBundle();
  const db = createMemoryDb({
    'walletPassRegistrations/dev1_ent_1_11999998888': {
      deviceLibraryIdentifier: 'dev1',
      passTypeIdentifier: bundle.passTypeIdentifier,
      serialNumber: 'ent_1_11999998888',
      pushToken: 'push_valid_token',
      enterpriseId: 'ent_1',
      phoneDigits: '11999998888',
    },
    'walletPassRegistrations/dev2_ent_1_11999998888': {
      deviceLibraryIdentifier: 'dev2',
      passTypeIdentifier: bundle.passTypeIdentifier,
      serialNumber: 'ent_1_11999998888',
      pushToken: 'push_stale_token',
      enterpriseId: 'ent_1',
      phoneDigits: '11999998888',
    },
  });

  const sentTokens = [];
  const mockSendPush = async ({ pushToken, passTypeIdentifier, certPem, keyPem }) => {
    sentTokens.push({ pushToken, passTypeIdentifier, hasCert: Boolean(certPem), hasKey: Boolean(keyPem) });
    if (pushToken === 'push_stale_token') {
      return { ok: false, status: 410, unregistered: true, reason: 'Unregistered' };
    }
    return { ok: true, status: 200, unregistered: false, reason: '' };
  };

  const result = await pushApplePassUpdatesForCard({
    db,
    enterpriseId: 'ent_1',
    phoneDigits: '11999998888',
    appleConfig: {
      passTypeIdentifier: bundle.passTypeIdentifier,
      p12Base64: bundle.p12Base64,
      p12Password: bundle.p12Password,
    },
    sendPushFn: mockSendPush,
  });

  assert.equal(result.attempted, 2);
  assert.equal(result.sent, 1);
  assert.equal(result.cleaned, 1);
  assert.equal(result.errors.length, 0);
  assert.equal(sentTokens.length, 2);
  assert.ok(sentTokens.every((t) => t.hasCert && t.hasKey));

  // Valid registration kept, stale 410 registration deleted
  assert.equal(db._store.has('walletPassRegistrations/dev1_ent_1_11999998888'), true);
  assert.equal(db._store.has('walletPassRegistrations/dev2_ent_1_11999998888'), false);
});
