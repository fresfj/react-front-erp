const test = require('node:test');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

// ----------------------------------------------------------------------
// In-memory Firestore (installed before the modules under test are loaded)
// ----------------------------------------------------------------------

const store = new Map();
let autoId = 0;
let txQueue = Promise.resolve();

function docRef(path) {
  if (path.split('/').length % 2 !== 0) throw new Error(`Invalid document path: ${path}`);
  return {
    path,
    id: path.split('/').pop(),
    get: async () => ({
      id: path.split('/').pop(),
      exists: store.has(path),
      data: () => store.get(path),
    }),
    set: async (data) => {
      store.set(path, { ...data });
    },
  };
}

const fakeDb = {
  settings: () => {},
  doc: docRef,
  collection: (path) => ({
    doc: () => {
      autoId += 1;
      return docRef(`${path}/auto${autoId}`);
    },
    add: async (data) => {
      autoId += 1;
      store.set(`${path}/auto${autoId}`, data);
    },
    where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) }),
  }),
  runTransaction: (fn) => {
    const run = txQueue.then(async () => {
      const writes = [];
      const result = await fn({
        get: (ref) => {
          assert.equal(writes.length, 0, 'transaction reads must precede writes');
          return ref.get();
        },
        set: (ref, data) => writes.push(() => store.set(ref.path, { ...data })),
        update: (ref, data) =>
          writes.push(() => store.set(ref.path, { ...store.get(ref.path), ...data })),
      });
      writes.forEach((write) => write());
      return result;
    });
    txQueue = run.catch(() => {});
    return run;
  },
};

const firestorePath = require.resolve('firebase-admin/firestore');
const realFirestore = require(firestorePath);
require.cache[firestorePath].exports = {
  Timestamp: realFirestore.Timestamp,
  FieldValue: realFirestore.FieldValue,
  getFirestore: () => fakeDb,
};

const {
  hashSecret,
  verifyHashedSecret,
  verifyCustomerOtp,
  requestCustomerOtp,
  normalizeBrPhoneDigits,
  evaluateOtpVerification,
  evaluateRateLimitWindow,
  validateCustomerSession,
} = require('./mcp-auth-otp');
const { sendDirectWhatsappTextForEnterprise } = require('../whatsapp/whatsapp-service');

const pathsUnder = (prefix) => [...store.keys()].filter((key) => key.startsWith(prefix));

test.beforeEach(() => store.clear());

async function requestOtp(overrides = {}) {
  let sent = null;
  const result = await requestCustomerOtp({
    db: fakeDb,
    enterpriseId: 'e1',
    slug: 'acai',
    storeName: 'Açaí do Zé',
    customerPhone: '+55 (91) 98888-7777',
    clientIp: '10.0.0.1',
    sendWhatsappText: async (message) => {
      sent = message;
      return { ok: true };
    },
    ...overrides,
  });
  return { result, sent, code: sent?.text.match(/\*(\d{6})\*/)?.[1] };
}

// ----------------------------------------------------------------------
// Pure helpers
// ----------------------------------------------------------------------

test('hashSecret + verifyHashedSecret validates exact match in constant time', () => {
  const hash = hashSecret('482910', 'salt-1');
  assert.equal(verifyHashedSecret('482910', hash, 'salt-1'), true);
  assert.equal(verifyHashedSecret('482911', hash, 'salt-1'), false);
  assert.equal(verifyHashedSecret('482910', '', 'salt-1'), false);
});

test('normalizeBrPhoneDigits strips country code 55 when 12-13 digits', () => {
  assert.equal(normalizeBrPhoneDigits('+55 (91) 98888-7777'), '91988887777');
  assert.equal(normalizeBrPhoneDigits('(91) 98888-7777'), '91988887777');
  // DDD 55 (RS) without country code must be preserved
  assert.equal(normalizeBrPhoneDigits('(55) 98888-7777'), '55988887777');
});

test('evaluateOtpVerification enforces expiry, used flag and max 5 attempts', () => {
  const now = 1_700_000_000_000;
  const salt = 's1';
  const base = {
    used: false,
    attempts: 0,
    expiresAtMs: now + 60_000,
    codeHash: hashSecret('123456', salt),
    salt,
  };
  const errorCodeFor = (patch, code = '123456') =>
    evaluateOtpVerification({ ...base, ...patch }, code, now).errorCode;

  assert.equal(errorCodeFor({ used: true }), 'otp_expired');
  assert.equal(errorCodeFor({ attempts: 5 }), 'otp_max_attempts');
  assert.equal(errorCodeFor({ expiresAtMs: now - 1 }), 'otp_expired');
  assert.equal(errorCodeFor({ expiresAtMs: now }), 'otp_expired');
  assert.equal(errorCodeFor({}, '000000'), 'otp_invalid');
  assert.equal(evaluateOtpVerification(base, '123456', now).ok, true);
});

test('evaluateRateLimitWindow blocks above maxCount within windowMs', () => {
  const now = 1_700_000_000_000;
  const windowMs = 15 * 60_000;
  assert.equal(
    evaluateRateLimitWindow({ count: 3, windowStartedAtMs: now - 10_000 }, now, windowMs, 3).allowed,
    false
  );
  assert.equal(
    evaluateRateLimitWindow({ count: 3, windowStartedAtMs: now - 16 * 60_000 }, now, windowMs, 3)
      .allowed,
    true
  );
});

// ----------------------------------------------------------------------
// OTP + session flow
// ----------------------------------------------------------------------

test('request -> verify -> validate issues a scoped session and never stores raw secrets', async () => {
  const { result, sent, code } = await requestOtp();
  assert.equal(result.ok, true);
  assert.equal(result.expiresInSeconds, 300);
  assert.equal(result.channel, 'whatsapp');
  assert.equal(sent.phoneDigits, '91988887777');
  assert.ok(!JSON.stringify(result).includes(code));
  assert.equal(store.get(`mcpOtpChallenges/${result.challengeId}`).code, undefined);

  const session = await verifyCustomerOtp({ db: fakeDb, challengeId: result.challengeId, code });
  assert.equal(session.ok, true);
  assert.equal(session.expiresInSeconds, 1800);

  const [sessionPath] = pathsUnder('mcpCustomerSessions/');
  assert.match(sessionPath, /^mcpCustomerSessions\/[0-9a-f]{64}$/);
  assert.equal(sessionPath, `mcpCustomerSessions/${hashSecret(session.sessionToken)}`);
  assert.ok(!JSON.stringify([...store]).includes(session.sessionToken));

  const validate = (expectedEnterpriseId, sessionToken = session.sessionToken) =>
    validateCustomerSession({ db: fakeDb, sessionToken, expectedEnterpriseId });
  assert.deepEqual(await validate('e1'), {
    enterpriseId: 'e1',
    slug: 'acai',
    phoneDigits: '91988887777',
  });
  assert.equal(await validate('e2'), null);
  assert.equal(await validate('e1', 'a/b'), null);
  assert.equal(await validate('e1', ''), null);

  store.get(sessionPath).expiresAt = realFirestore.Timestamp.fromMillis(Date.now() - 1);
  assert.equal(await validate('e1'), null);
});

test('a challenge can only be redeemed once, even concurrently', async () => {
  const { result, code } = await requestOtp();
  const attempt = () => verifyCustomerOtp({ db: fakeDb, challengeId: result.challengeId, code });
  const outcomes = await Promise.all([attempt(), attempt()]);
  assert.deepEqual(outcomes.map((o) => o.ok).sort(), [false, true]);
  assert.equal(pathsUnder('mcpCustomerSessions/').length, 1);
});

test('five wrong codes lock the challenge, even for the right code', async () => {
  const { result, code } = await requestOtp();
  const wrong = code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i += 1) {
    const res = await verifyCustomerOtp({ db: fakeDb, challengeId: result.challengeId, code: wrong });
    assert.equal(res.errorCode, 'otp_invalid');
  }
  const locked = await verifyCustomerOtp({ db: fakeDb, challengeId: result.challengeId, code });
  assert.equal(locked.errorCode, 'otp_max_attempts');
});

test('verifyCustomerOtp rejects malformed challengeId before touching Firestore', async () => {
  const untouchable = {
    doc: () => assert.fail('db.doc must not be called'),
    runTransaction: () => assert.fail('runTransaction must not be called'),
  };
  for (const challengeId of ['', null, 'a/b', '../x', '..', '__x__', {}, 'x'.repeat(200)]) {
    const res = await verifyCustomerOtp({ db: untouchable, challengeId, code: '123456' });
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'otp_invalid');
  }
});

test('requestCustomerOtp rejects invalid phones without consuming rate limit', async () => {
  const { result, sent } = await requestOtp({ customerPhone: '12345' });
  assert.equal(result.errorCode, 'invalid_phone');
  assert.equal(sent, null);
  assert.equal(store.size, 0);
});

test('per-phone limit blocks the 4th request without consuming the IP quota', async () => {
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await requestOtp()).result.ok, true);
  }
  const { result, sent } = await requestOtp();
  assert.equal(result.errorCode, 'otp_rate_limited');
  assert.equal(sent, null);
  const [ipPath] = pathsUnder('mcpRateLimits/otp_ip_');
  assert.equal(store.get(ipPath).count, 3);
});

test('per-IP limit blocks the 11th request across different phones', async () => {
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await requestOtp({ customerPhone: `9198888770${i}` })).result.ok, true);
  }
  const { result } = await requestOtp({ customerPhone: '91977776666' });
  assert.equal(result.errorCode, 'otp_rate_limited');
});

test('requestCustomerOtp fails gracefully when WhatsApp is unavailable or throws', async () => {
  const unavailable = [
    async () => ({ ok: false, reason: 'integration_disabled' }),
    async () => {
      throw new Error('boom');
    },
  ];
  for (const sendWhatsappText of unavailable) {
    const { result } = await requestOtp({ sendWhatsappText });
    assert.equal(result.errorCode, 'whatsapp_not_configured');
  }
  assert.equal(pathsUnder('mcpOtpChallenges/').length, 0);
});

// ----------------------------------------------------------------------
// sendDirectWhatsappTextForEnterprise
// ----------------------------------------------------------------------

const DIRECT_MESSAGE = { enterpriseId: 'e1', phoneDigits: '91988887777', text: 'código 482910' };

function seedEnterprise(patch = {}) {
  store.set('enterprises/e1', {
    subscription: { status: 'active', planCode: 'ultra' },
    whatsappIntegration: { enabled: true, instanceName: 'ULTRA_ACAI' },
    ...patch,
  });
}

test('sendDirectWhatsappTextForEnterprise returns a reason instead of throwing', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => assert.fail('must not send'));
  const reasonFor = async (patch = {}) => {
    const res = await sendDirectWhatsappTextForEnterprise({ ...DIRECT_MESSAGE, ...patch });
    assert.equal(res.ok, false);
    return res.reason;
  };

  assert.equal(await reasonFor({ enterpriseId: '' }), 'missing_params');
  assert.equal(await reasonFor({ phoneDigits: '123' }), 'invalid_phone');
  assert.equal(await reasonFor(), 'enterprise_not_found');
  seedEnterprise({ whatsappIntegration: { enabled: false } });
  assert.equal(await reasonFor(), 'integration_disabled');
  seedEnterprise({ subscription: { status: 'active', planCode: 'free' } });
  assert.equal(await reasonFor(), 'plan_not_ultra_active');
  seedEnterprise();
  assert.equal(await reasonFor(), 'evolution_not_configured');
  assert.equal(await reasonFor({ enterpriseId: 'a/b' }), 'send_failed');
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('sendDirectWhatsappTextForEnterprise sends via Evolution and never logs the text', async (t) => {
  seedEnterprise();
  store.set('platformSecrets/evolution', { baseUrl: 'https://evo.test/', apiKey: crypto.randomUUID() });
  let ok = true;
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => ({
    ok,
    status: ok ? 200 : 500,
    text: async () => (ok ? '{}' : '{"message":"rejected: código 482910"}'),
  }));
  t.mock.method(console, 'error', () => {});

  assert.deepEqual(await sendDirectWhatsappTextForEnterprise(DIRECT_MESSAGE), { ok: true });
  const [url, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, 'https://evo.test/message/sendText/ULTRA_ACAI');
  assert.deepEqual(JSON.parse(init.body), { number: '5591988887777', text: DIRECT_MESSAGE.text });

  ok = false;
  assert.deepEqual(await sendDirectWhatsappTextForEnterprise(DIRECT_MESSAGE), {
    ok: false,
    reason: 'send_failed',
  });
  assert.ok(!JSON.stringify([...store]).includes('482910'));
});
