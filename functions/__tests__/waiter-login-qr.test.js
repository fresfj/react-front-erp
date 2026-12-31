const test = require('node:test');
const assert = require('node:assert/strict');

const {
  canonicalWaiterLoginQr,
  signWaiterLoginQr,
  parseWaiterLoginQrPayload,
  verifyWaiterLoginQrPayload,
  canAccessWaiterApp,
  readWaiterLoginQrSecret,
} = require('../auth/waiter-login-qr');

const SECRET = 'test-waiter-qr-secret';

test('canonical payload joins prefix, tenant, uid and version', () => {
  assert.equal(canonicalWaiterLoginQr('loja-1', 'UidABC', 2), 'W1.loja-1.UidABC.2');
});

test('sign and verify round-trip', () => {
  const payload = signWaiterLoginQr(SECRET, 'loja-1', 'UidABC', 1);
  assert.match(payload, /^W1\.loja-1\.UidABC\.1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(verifyWaiterLoginQrPayload(SECRET, payload), {
    enterpriseId: 'loja-1',
    uid: 'UidABC',
    version: 1,
  });
});

test('tampered hmac is rejected', () => {
  const payload = signWaiterLoginQr(SECRET, 'loja-1', 'UidABC', 1);
  const broken = `${payload.slice(0, -2)}aa`;
  assert.equal(verifyWaiterLoginQrPayload(SECRET, broken), null);
});

test('parse rejects dots inside ids, zero version and wrong prefix', () => {
  assert.equal(parseWaiterLoginQrPayload('W1.loja.1.UidABC.1.abc'), null);
  assert.equal(parseWaiterLoginQrPayload('W1.loja-1.UidABC.0.abc'), null);
  assert.equal(parseWaiterLoginQrPayload('W1.loja-1.UidABC.01.abc'), null);
  assert.equal(parseWaiterLoginQrPayload('W2.loja-1.UidABC.1.abc'), null);
});

test('canAccessWaiterApp matches erp-core tables rule', () => {
  assert.equal(canAccessWaiterApp('admin', null), true);
  assert.equal(canAccessWaiterApp('gestor', null), true);
  assert.equal(canAccessWaiterApp('operador', ['tables']), true);
  assert.equal(canAccessWaiterApp('operador', ['pos']), false);
  assert.equal(canAccessWaiterApp('operador', null), false);
});

test('missing secret is null', () => {
  assert.equal(readWaiterLoginQrSecret({}), null);
  assert.equal(readWaiterLoginQrSecret({ WAITER_LOGIN_QR_HMAC_SECRET: '  abc  ' }), 'abc');
});

const { createWaiterLoginQrHandlers } = require('../auth/waiter-login-qr');

function memoryDb(seed = {}) {
  const docs = new Map(Object.entries(seed));
  return {
    docs,
    doc(path) {
      return {
        path,
        async get() {
          const data = docs.get(path);
          return { exists: Boolean(data), data: () => data };
        },
        async set(value, options) {
          const prev = options?.merge ? docs.get(path) || {} : {};
          docs.set(path, { ...prev, ...value });
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        async get(ref) {
          return ref.get();
        },
        set(ref, value, options) {
          const prev = options?.merge ? docs.get(ref.path) || {} : {};
          docs.set(ref.path, { ...prev, ...value });
        },
      };
      return fn(tx);
    },
  };
}

function fakeAuth(users) {
  return {
    async getUser(uid) {
      const user = users[uid];
      if (!user) {
        const err = new Error('not found');
        err.code = 'auth/user-not-found';
        throw err;
      }
      return user;
    },
    async createCustomToken(uid) {
      return `token-${uid}`;
    },
  };
}

function adminRequest(data) {
  return {
    auth: { uid: 'admin-1', token: { enterpriseId: 'loja-1', role: 'admin' } },
    data,
    rawRequest: { ip: '1.1.1.1', headers: {} },
  };
}

test('generate creates version 1 for operador with tables', async () => {
  const db = memoryDb({
    'enterprises/loja-1/members/wait-1': {
      role: 'operador',
      permissions: ['tables'],
      active: true,
    },
  });
  const handlers = createWaiterLoginQrHandlers({
    db,
    auth: fakeAuth({ 'wait-1': { uid: 'wait-1', customClaims: { enterpriseId: 'loja-1', role: 'operador' } } }),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const result = await handlers.generateWaiterLoginQr(
    adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' })
  );
  assert.equal(result.exists, true);
  assert.equal(verifyWaiterLoginQrPayload(SECRET, result.payload).version, 1);
});

test('generate refuses operador without tables', async () => {
  const db = memoryDb({
    'enterprises/loja-1/members/pos-1': {
      role: 'operador',
      permissions: ['pos'],
      active: true,
    },
  });
  const handlers = createWaiterLoginQrHandlers({
    db,
    auth: fakeAuth({ 'pos-1': { uid: 'pos-1', customClaims: { enterpriseId: 'loja-1', role: 'operador' } } }),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  await assert.rejects(
    () => handlers.generateWaiterLoginQr(adminRequest({ enterpriseId: 'loja-1', uid: 'pos-1' })),
    (err) => err.code === 'failed-precondition'
  );
});

test('exchange rejects old version after rotate', async () => {
  const db = memoryDb({
    'enterprises/loja-1/members/wait-1': {
      role: 'operador',
      permissions: ['tables'],
      active: true,
    },
  });
  const handlers = createWaiterLoginQrHandlers({
    db,
    auth: fakeAuth({ 'wait-1': { uid: 'wait-1', customClaims: { enterpriseId: 'loja-1', role: 'operador' } } }),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const first = await handlers.generateWaiterLoginQr(
    adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' })
  );
  await handlers.generateWaiterLoginQr(
    adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1', rotate: true })
  );
  await assert.rejects(
    () =>
      handlers.exchangeWaiterLoginQr({
        data: { payload: first.payload },
        rawRequest: { ip: '8.8.8.8', headers: {} },
      }),
    (err) => err.code === 'permission-denied'
  );
});

test('exchange refuses missing secret', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(),
    auth: fakeAuth({}),
    secret: null,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  await assert.rejects(
    () =>
      handlers.exchangeWaiterLoginQr({
        data: { payload: 'W1.loja-1.UidABC.1.abc' },
        rawRequest: { ip: '8.8.8.8', headers: {} },
      }),
    (err) => err.code === 'failed-precondition'
  );
});

test('operador cannot generate', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(),
    auth: fakeAuth({}),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  await assert.rejects(
    () =>
      handlers.generateWaiterLoginQr({
        auth: { uid: 'op-1', token: { enterpriseId: 'loja-1', role: 'operador' } },
        data: { enterpriseId: 'loja-1', uid: 'wait-1' },
        rawRequest: { ip: '1.1.1.1', headers: {} },
      }),
    (err) => err.code === 'permission-denied'
  );
});

function waiterSeed(uid = 'wait-1', member = {}) {
  return {
    [`enterprises/loja-1/members/${uid}`]: {
      role: 'operador',
      permissions: ['tables'],
      active: true,
      ...member,
    },
  };
}

function waiterAuth(uid = 'wait-1', claims = { enterpriseId: 'loja-1', role: 'operador' }) {
  return fakeAuth({ [uid]: { uid, customClaims: claims } });
}

function exchangeRequest(payload, ip = '8.8.8.8', headers = {}) {
  return { data: { payload }, rawRequest: { ip, headers } };
}

test('exchange with a good signature returns a custom token', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(waiterSeed()),
    auth: waiterAuth(),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const generated = await handlers.generateWaiterLoginQr(
    adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' })
  );
  const result = await handlers.exchangeWaiterLoginQr(exchangeRequest(generated.payload));
  assert.equal(result.customToken, 'token-wait-1');
});

test('exchange rejects tampered HMAC', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(waiterSeed()),
    auth: waiterAuth(),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const generated = await handlers.generateWaiterLoginQr(
    adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' })
  );
  const broken = `${generated.payload.slice(0, -2)}aa`;
  await assert.rejects(
    () => handlers.exchangeWaiterLoginQr(exchangeRequest(broken)),
    (err) => err.code === 'permission-denied' && err.message === 'Invalid QR'
  );
});

test('exchange rejects revoked QR', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(waiterSeed()),
    auth: waiterAuth(),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const generated = await handlers.generateWaiterLoginQr(
    adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' })
  );
  await handlers.revokeWaiterLoginQr(adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' }));
  await assert.rejects(
    () => handlers.exchangeWaiterLoginQr(exchangeRequest(generated.payload)),
    (err) => err.code === 'permission-denied' && err.message === 'Invalid QR'
  );
});

test('exchange refuses member without tables', async () => {
  const db = memoryDb({
    'enterprises/loja-1/members/pos-1': {
      role: 'operador',
      permissions: ['pos'],
      active: true,
    },
    'enterprises/loja-1/waiterLoginQr/pos-1': {
      enterpriseId: 'loja-1',
      uid: 'pos-1',
      version: 1,
      revoked: false,
    },
  });
  const handlers = createWaiterLoginQrHandlers({
    db,
    auth: waiterAuth('pos-1'),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const payload = signWaiterLoginQr(SECRET, 'loja-1', 'pos-1', 1);
  await assert.rejects(
    () => handlers.exchangeWaiterLoginQr(exchangeRequest(payload)),
    (err) => err.code === 'permission-denied' && err.message === 'Invalid QR'
  );
});

test('exchange refuses inactive member', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(waiterSeed('wait-1', { active: false })),
    auth: waiterAuth(),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  await assert.rejects(
    () => handlers.generateWaiterLoginQr(adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' })),
    (err) => err.code === 'failed-precondition'
  );
  const db = memoryDb({
    ...waiterSeed('wait-1', { active: false }),
    'enterprises/loja-1/waiterLoginQr/wait-1': {
      enterpriseId: 'loja-1',
      uid: 'wait-1',
      version: 1,
      revoked: false,
    },
  });
  const exchangeHandlers = createWaiterLoginQrHandlers({
    db,
    auth: waiterAuth(),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const payload = signWaiterLoginQr(SECRET, 'loja-1', 'wait-1', 1);
  await assert.rejects(
    () => exchangeHandlers.exchangeWaiterLoginQr(exchangeRequest(payload)),
    (err) => err.code === 'permission-denied' && err.message === 'Invalid QR'
  );
});

test('exchange rejects payload signed for another enterpriseId', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(waiterSeed()),
    auth: waiterAuth(),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  await handlers.generateWaiterLoginQr(adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' }));
  const otherTenant = signWaiterLoginQr(SECRET, 'loja-2', 'wait-1', 1);
  await assert.rejects(
    () => handlers.exchangeWaiterLoginQr(exchangeRequest(otherTenant)),
    (err) => err.code === 'permission-denied' && err.message === 'Invalid QR'
  );
});

test('exchange rate limit uses platform IP and ignores x-forwarded-for', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(waiterSeed()),
    auth: waiterAuth(),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const generated = await handlers.generateWaiterLoginQr(
    adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' })
  );
  for (let i = 0; i < 20; i += 1) {
    const result = await handlers.exchangeWaiterLoginQr(
      exchangeRequest(generated.payload, '9.9.9.9', { 'x-forwarded-for': `10.0.0.${i}` })
    );
    assert.equal(result.customToken, 'token-wait-1');
  }
  await assert.rejects(
    () =>
      handlers.exchangeWaiterLoginQr(
        exchangeRequest(generated.payload, '9.9.9.9', { 'x-forwarded-for': '8.8.8.8' })
      ),
    (err) => err.code === 'resource-exhausted'
  );
});

test('missing member doc cannot exchange even if claims would be admin', async () => {
  const db = memoryDb({
    'enterprises/loja-1/waiterLoginQr/adm-1': {
      enterpriseId: 'loja-1',
      uid: 'adm-1',
      version: 1,
      revoked: false,
    },
  });
  const handlers = createWaiterLoginQrHandlers({
    db,
    auth: waiterAuth('adm-1', { enterpriseId: 'loja-1', role: 'admin' }),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  await assert.rejects(
    () => handlers.generateWaiterLoginQr(adminRequest({ enterpriseId: 'loja-1', uid: 'adm-1' })),
    (err) => err.code === 'failed-precondition'
  );
  await assert.rejects(
    () => handlers.getWaiterLoginQr(adminRequest({ enterpriseId: 'loja-1', uid: 'adm-1' })),
    (err) => err.code === 'failed-precondition'
  );
  const payload = signWaiterLoginQr(SECRET, 'loja-1', 'adm-1', 1);
  await assert.rejects(
    () => handlers.exchangeWaiterLoginQr(exchangeRequest(payload)),
    (err) => err.code === 'permission-denied' && err.message === 'Invalid QR'
  );
});

test('get and revoke reject dots in enterpriseId or uid', async () => {
  const handlers = createWaiterLoginQrHandlers({
    db: memoryDb(),
    auth: fakeAuth({}),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  await assert.rejects(
    () => handlers.getWaiterLoginQr(adminRequest({ enterpriseId: 'loja.1', uid: 'wait-1' })),
    (err) => err.code === 'invalid-argument'
  );
  await assert.rejects(
    () => handlers.revokeWaiterLoginQr(adminRequest({ enterpriseId: 'loja-1', uid: 'wait.1' })),
    (err) => err.code === 'invalid-argument'
  );
});

test('exchange rethrows infrastructure errors instead of Invalid QR', async () => {
  const db = memoryDb(waiterSeed());
  const handlers = createWaiterLoginQrHandlers({
    db,
    auth: waiterAuth(),
    secret: SECRET,
    nowIso: () => '2026-12-31T00:00:00.000Z',
  });
  const generated = await handlers.generateWaiterLoginQr(
    adminRequest({ enterpriseId: 'loja-1', uid: 'wait-1' })
  );
  const originalDoc = db.doc.bind(db);
  db.doc = (path) => {
    const ref = originalDoc(path);
    if (path.includes('/members/')) {
      return {
        ...ref,
        async get() {
          throw new Error('firestore unavailable');
        },
      };
    }
    return ref;
  };
  await assert.rejects(
    () => handlers.exchangeWaiterLoginQr(exchangeRequest(generated.payload, '7.7.7.7')),
    (err) => err.message === 'firestore unavailable' && err.code !== 'permission-denied'
  );
});
