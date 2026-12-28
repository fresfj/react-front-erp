const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const {
  base64UrlEncode,
  buildGoogleClassId,
  buildGoogleObjectId,
  buildGoogleLoyaltyClassPayload,
  buildGoogleLoyaltyObjectPayload,
  signGoogleSaveJwt,
  sendGoogleWalletMessage,
} = require('./google-wallet-provider');

const { privateKey: TEST_PRIVATE_KEY_PEM, publicKey: TEST_PUBLIC_KEY_PEM } =
  crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

test('buildGoogleClassId and buildGoogleObjectId produce Google Wallet compliant IDs', () => {
  assert.equal(buildGoogleClassId('3388000000012345678', 'acai do norte!'), '3388000000012345678.loyalty_acai_do_norte_');
  assert.equal(
    buildGoogleObjectId('3388000000012345678', 'ent-1/abc', '91988887777'),
    '3388000000012345678.ent-1_abc_91988887777'
  );
  assert.equal(base64UrlEncode('hello+world/='), Buffer.from('hello+world/=').toString('base64url'));
});

test('buildGoogleLoyaltyClassPayload includes logo, color, geofence and utm link', () => {
  const payload = buildGoogleLoyaltyClassPayload({
    issuerId: '3388000000012345678',
    enterpriseId: 'ent-1',
    enterprise: { name: 'Super Açaí Ltda', tradeName: 'Super Açaí' },
    store: {
      slug: 'super-acai',
      storeName: 'Super Açaí Belém',
      logoUrl: 'https://cdn.example.com/logo.png',
      deliveryArea: {
        originLat: -1.4558,
        originLng: -48.5044,
      },
    },
    loyaltyConfig: {
      enabled: true,
      walletCardColor: '#1B5E20',
      stampsGoal: 10,
      rewardDescription: '1 Açaí 500ml grátis',
    },
    baseUrl: 'https://loja.exemplo.com.br',
  });

  assert.equal(payload.id, '3388000000012345678.loyalty_ent-1');
  assert.equal(payload.issuerName, 'Super Açaí Belém');
  assert.equal(payload.reviewStatus, 'UNDER_REVIEW');
  assert.equal(payload.hexBackgroundColor, '#1B5E20');
  assert.equal(payload.programLogo?.sourceUri?.uri, 'https://cdn.example.com/logo.png');
  assert.deepEqual(payload.locations, [{ latitude: -1.4558, longitude: -48.5044 }]);
  assert.equal(
    payload.linksModuleData?.uris?.[0]?.uri,
    'https://loja.exemplo.com.br/p/super-acai?utm_source=google_wallet'
  );
  assert.equal(payload.localizedIssuerName?.defaultValue?.language, 'pt-BR');
  assert.equal(payload.localizedProgramName?.defaultValue?.language, 'pt-BR');
});

test('buildGoogleLoyaltyClassPayload omits geofence and invalid logo when absent', () => {
  const payload = buildGoogleLoyaltyClassPayload({
    issuerId: '3388000000012345678',
    enterpriseId: 'ent-2',
    enterprise: { name: 'Loja Sem Logo' },
    store: {
      slug: 'loja-sem-logo',
      logoUrl: 'http://insecure.example.com/logo.png',
      deliveryArea: { originLat: null, originLng: undefined },
    },
    loyaltyConfig: {},
    baseUrl: 'https://loja.exemplo.com.br/',
  });

  assert.equal(payload.hexBackgroundColor, '#00A76F');
  assert.equal(payload.programLogo, undefined);
  assert.equal(payload.locations, undefined);
  assert.equal(
    payload.linksModuleData?.uris?.[0]?.uri,
    'https://loja.exemplo.com.br/p/loja-sem-logo?utm_source=google_wallet'
  );
});

test('buildGoogleLoyaltyClassPayload uses the public storefront origin', () => {
  const payload = buildGoogleLoyaltyClassPayload({
    issuerId: '3388000000012345678',
    enterpriseId: 'ent-3',
    store: { slug: 'desenvolvimento-inteligente-ltda', storeName: 'DS3I' },
    baseUrl: 'https://app.ds3i.com.br',
  });

  assert.equal(
    payload.linksModuleData?.uris?.[0]?.uri,
    'https://app.ds3i.com.br/p/desenvolvimento-inteligente-ltda?utm_source=google_wallet'
  );
});

test('buildGoogleLoyaltyObjectPayload formats stamps, points, rewards, QR barcode and text modules', () => {
  const objPoints = buildGoogleLoyaltyObjectPayload({
    issuerId: '3388000000012345678',
    enterpriseId: 'ent-1',
    card: {
      phoneDigits: '91988887777',
      cardCode: 'FID-8K4P-2910',
      customerName: 'Maria Silva',
      stampsCount: 4,
      pointsBalance: 85,
      rewardsAvailable: 0,
      lastMessage: 'Você ganhou +1 selo!',
    },
    loyaltyConfig: {
      stampsGoal: 10,
      minOrderValue: 25,
      rewardDescription: 'R$ 15 de desconto',
    },
    qrPayload: 'FID1:ent-1:91988887777:FID-8K4P-2910:0123456789abcdef',
  });

  assert.equal(objPoints.id, '3388000000012345678.ent-1_91988887777');
  assert.equal(objPoints.classId, '3388000000012345678.loyalty_ent-1');
  assert.equal(objPoints.state, 'ACTIVE');
  assert.equal(objPoints.accountId, 'FID-8K4P-2910');
  assert.equal(objPoints.accountName, 'Maria Silva');
  assert.deepEqual(objPoints.loyaltyPoints, {
    label: 'Selos',
    balance: { string: '4/10' },
  });
  assert.deepEqual(objPoints.secondaryLoyaltyPoints, {
    label: 'Pontos',
    balance: { int: 85 },
  });
  assert.deepEqual(objPoints.barcode, {
    type: 'QR_CODE',
    value: 'FID1:ent-1:91988887777:FID-8K4P-2910:0123456789abcdef',
    alternateText: 'FID-8K4P-2910',
  });
  assert.ok(Array.isArray(objPoints.textModulesData));
  assert.ok(objPoints.textModulesData.some((m) => String(m.body).includes('Você ganhou +1 selo!')));

  const objReward = buildGoogleLoyaltyObjectPayload({
    issuerId: '3388000000012345678',
    enterpriseId: 'ent-1',
    card: {
      phoneDigits: '91988887777',
      cardCode: 'FID-8K4P-2910',
      customerName: '',
      stampsCount: 0,
      pointsBalance: 120,
      rewardsAvailable: 2,
    },
    loyaltyConfig: { stampsGoal: 10 },
    qrPayload: 'FID1:ent-1:91988887777:FID-8K4P-2910:0123456789abcdef',
  });

  assert.equal(objReward.accountName, 'Cliente');
  assert.deepEqual(objReward.secondaryLoyaltyPoints, {
    label: 'Recompensas',
    balance: { string: '2 disponível(is)' },
  });
});

test('signGoogleSaveJwt produces verifiable RS256 JWT and Google Save URL', () => {
  const serviceAccountEmail = 'wallet-issuer@my-project.iam.gserviceaccount.com';
  const loyaltyClasses = [{ id: '3388000000012345678.loyalty_ent-1' }];
  const loyaltyObjects = [{ id: '3388000000012345678.ent-1_91988887777' }];
  const origins = ['https://loja.exemplo.com.br'];

  const { jwt, saveUrl } = signGoogleSaveJwt({
    serviceAccountEmail,
    privateKeyPem: TEST_PRIVATE_KEY_PEM,
    loyaltyObjects,
    loyaltyClasses,
    origins,
  });

  assert.equal(saveUrl, `https://pay.google.com/gp/v/save/${jwt}`);

  const parts = jwt.split('.');
  assert.equal(parts.length, 3);
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  assert.equal(header.alg, 'RS256');
  assert.equal(header.typ, 'JWT');
  assert.equal(payload.iss, serviceAccountEmail);
  assert.equal(payload.aud, 'google');
  assert.equal(payload.typ, 'savetowallet');
  assert.equal(typeof payload.iat, 'number');
  assert.deepEqual(payload.origins, origins);
  assert.deepEqual(payload.payload.loyaltyClasses, loyaltyClasses);
  assert.deepEqual(payload.payload.loyaltyObjects, loyaltyObjects);

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const valid = verifier.verify(TEST_PUBLIC_KEY_PEM, Buffer.from(sigB64, 'base64url'));
  assert.equal(valid, true);
});

test('sendGoogleWalletMessage exchanges OAuth2 token and posts TEXT_AND_NOTIFY message', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'mock-google-token', expires_in: 3600 }),
        text: async () => JSON.stringify({ access_token: 'mock-google-token', expires_in: 3600 }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: '3388000000012345678.ent-1_91988887777' }),
      text: async () => JSON.stringify({ id: '3388000000012345678.ent-1_91988887777' }),
    };
  };

  const result = await sendGoogleWalletMessage({
    googleConfig: {
      issuerId: '3388000000012345678',
      serviceAccountEmail: 'msg-test@my-project.iam.gserviceaccount.com',
      serviceAccountPrivateKeyPem: TEST_PRIVATE_KEY_PEM,
    },
    objectId: '3388000000012345678.ent-1_91988887777',
    header: 'Super Açaí',
    body: 'Hoje tem promoção em dobro!',
    fetchFn: mockFetch,
  });

  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token');
  assert.equal(
    calls[1].url,
    'https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/3388000000012345678.ent-1_91988887777/addMessage'
  );
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer mock-google-token');

  const sentBody = JSON.parse(calls[1].options.body);
  assert.deepEqual(sentBody, {
    message: {
      header: 'Super Açaí',
      body: 'Hoje tem promoção em dobro!',
      messageType: 'TEXT_AND_NOTIFY',
    },
  });
});
