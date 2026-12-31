# QR de autenticação do garçom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O gestor gera um crachá QR em `/dashboard/team/list` e o garçom entra no app lendo esse QR, sem senha no celular.

**Architecture:** Functions assinam `W1.<enterpriseId>.<uid>.<version>.<hmac>` com `WAITER_LOGIN_QR_HMAC_SECRET`. O estado vive em `enterprises/{enterpriseId}/waiterLoginQr/{uid}` e o client não lê essa coleção. O CRM pede o payload autenticado e desenha o QR. O app lê só tipo `qr`, chama `exchangeWaiterLoginQr` e entra com `signInWithCustomToken`. Login por e-mail e senha permanece.

**Tech Stack:** Firebase Functions v2 `onCall`, Admin SDK custom token, Firestore rules default-deny, CRM Minimals + `qrcode.react`, Expo SDK 58 + `expo-camera`, Vitest na raiz, `node --test` em `functions/`.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-31-waiter-qr-auth-design.md`
- Fatia: QR de login do garçom. CRM gera, app lê, Function troca por sessão
- Abordagem: payload HMAC-SHA256. Sem senha, token ou segredo no QR ou no Firestore
- Quem recebe: `canAccessWaiterApp(role, permissions)` e membro `active !== false`
- Quem gera: `platformAdmin`, ou admin/gestor da mesma loja. Mesma guarda de `inviteMember`
- Primeira geração: só no diálogo, botão **Gerar**
- Regenerar sobe `version`. Revogar marca `revoked`. Sessões abertas permanecem
- Sem `tables` ou membro inativo: a troca recusa na hora. Sessão já aberta segue o bloqueio atual
- Rate limit da troca: 20 tentativas por IP a cada 10 minutos. Estouro: `resource-exhausted`. Sem retry em loop
- Segredo: `WAITER_LOGIN_QR_HMAC_SECRET` só no ambiente das Functions. Ausente: falha fechado. Nunca no git
- Payload: `W1.<enterpriseId>.<uid>.<version>.<hmacBase64Url>`. `version` inteiro ≥ 1, sem zeros à esquerda. `enterpriseId` e `uid` sem `.`
- HMAC cobre exatamente `W1.<enterpriseId>.<uid>.<version>`. Comparação em tempo constante
- Coleção `waiterLoginQr` e `waiterLoginQrRateLimits`: client `allow read, write: if false`
- App: **Entrar com QR** abaixo de Entrar. `/login-qr-scan` em `fullScreenModal`. Só `qr`. Sem digitação manual
- Câmera no primeiro uso. Recusa: volta ao login. Sem microfone. Sem pacote nativo novo
- i18n app `pt`/`en`/`es`. CRM `src/locales/langs/{pt,en,es}/common.json`
- Visual: CRM diálogo Minimals + `QRCodeSVG` size 184. App kit e tokens. Toque ≥ 44. Espaço múltiplo de 8
- App: `npx eslint --fix` + `--max-warnings=0` e `npx tsc --noEmit` em `app/`
- Raiz: `./node_modules/.bin/eslint --fix` + `--max-warnings=0` nos `.ts`/`.tsx` CRM e `./node_modules/.bin/tsc --noEmit`
- Testes app: `yarn vitest run app/src/lib/waiter-login-qr.test.ts`
- Testes functions: `node --test functions/__tests__/waiter-login-qr.test.js`
- Commit só quando o usuário pedir
- Smoke nativo sem Simulator = `not-run`. Proibido PASS falso
- Não logar payload, custom token, secret ou e-mail
- Não instalar pacote novo
- Rules: alterar `firestore.rules` neste repo. Deploy só se o usuário pedir: `firebase deploy --only firestore:rules --project checkout-shop-b5bb3`

## File map

| File | Responsibility |
|------|----------------|
| `functions/auth/waiter-login-qr.js` | HMAC, parse, elegibilidade, handlers, rate limit |
| `functions/__tests__/waiter-login-qr.test.js` | Casos puros e handlers com fake db/auth |
| `functions/index.js` | Exporta as quatro callables |
| `firestore.rules` | Deny client em `waiterLoginQr` e `waiterLoginQrRateLimits` |
| `src/api/firestore/platform.ts` | Wrappers autenticados do CRM |
| `src/locales/langs/pt/common.json` | Copy CRM pt |
| `src/locales/langs/en/common.json` | Copy CRM en |
| `src/locales/langs/es/common.json` | Copy CRM es |
| `src/sections/team/waiter-login-qr-dialog.tsx` | Diálogo QR |
| `src/sections/team/team-table-row.tsx` | Item **QR do app** |
| `src/sections/team/view/team-list-view.tsx` | Abre o diálogo |
| `app/src/lib/waiter-login-qr.ts` | Parse do payload no app |
| `app/src/lib/waiter-login-qr.test.ts` | Casos do parse |
| `app/src/locales/pt.json` | Copy app pt |
| `app/src/locales/en.json` | Copy app en |
| `app/src/locales/es.json` | Copy app es |
| `app/src/auth/session.tsx` | `signInWithQrToken` |
| `app/src/app/login.tsx` | Botão **Entrar com QR** |
| `app/src/app/login-qr-scan.tsx` | Câmera tela cheia pré-login |
| `app/src/app/_layout.tsx` | `Stack.Screen name="login-qr-scan"` |

---

### Task 1: Helpers puros de payload HMAC

**Files:**
- Create: `functions/auth/waiter-login-qr.js`
- Create: `functions/__tests__/waiter-login-qr.test.js`

**Interfaces:**
- Consumes: `node:crypto`
- Produces:
  - `canonicalWaiterLoginQr(enterpriseId: string, uid: string, version: number): string`
  - `signWaiterLoginQr(secret: string, enterpriseId: string, uid: string, version: number): string`
  - `parseWaiterLoginQrPayload(payload: string): { enterpriseId: string, uid: string, version: number, hmac: string } | null`
  - `verifyWaiterLoginQrPayload(secret: string, payload: string): { enterpriseId: string, uid: string, version: number } | null`
  - `canAccessWaiterApp(role: string | null, permissions: string[] | null): boolean`
  - `readWaiterLoginQrSecret(env: NodeJS.ProcessEnv): string | null`

- [ ] **Step 1: Write the failing test**

Create `functions/__tests__/waiter-login-qr.test.js`:

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test functions/__tests__/waiter-login-qr.test.js`

Expected: FAIL with `Cannot find module '../auth/waiter-login-qr'`

- [ ] **Step 3: Write minimal implementation**

Create `functions/auth/waiter-login-qr.js` with the pure helpers only. Handlers come in Task 3.

```js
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

module.exports = {
  canonicalWaiterLoginQr,
  signWaiterLoginQr,
  parseWaiterLoginQrPayload,
  verifyWaiterLoginQrPayload,
  canAccessWaiterApp,
  readWaiterLoginQrSecret,
};
```

Keep `HttpsError` imported only after Task 3 needs it. If Task 1 lint of unused import is not applicable in JS, leave the require for Task 3 or add it in Task 3.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test functions/__tests__/waiter-login-qr.test.js`

Expected: PASS, 6 tests

- [ ] **Step 5: Commit**

Skip unless the user asked to commit.

---

### Task 2: Firestore rules deny client

**Files:**
- Modify: `firestore.rules` after `match /enterprises/{enterpriseId}/members/{uid}`

**Interfaces:**
- Consumes: default deny already at the end of the file
- Produces: explicit deny for `waiterLoginQr` and `waiterLoginQrRateLimits`

- [ ] **Step 1: Add explicit deny matches**

Insert immediately after the `members` match:

```
    match /enterprises/{enterpriseId}/waiterLoginQr/{uid} {
      allow read, write: if false;
    }
```

Insert immediately before `// === Deny everything else ===`:

```
    match /waiterLoginQrRateLimits/{id} {
      allow read, write: if false;
    }
```

Do not deploy unless the user asks.

- [ ] **Step 2: Confirm default deny still present**

Run: `rg -n "waiterLoginQr|Deny everything else" firestore.rules`

Expected: both new matches and the final `match /{document=**}`.

- [ ] **Step 3: Commit**

Skip unless the user asked to commit.

---

### Task 3: Callables generate, get, revoke, exchange

**Files:**
- Modify: `functions/auth/waiter-login-qr.js`
- Modify: `functions/index.js`
- Modify: `functions/__tests__/waiter-login-qr.test.js`

**Interfaces:**
- Consumes: helpers from Task 1
- Produces:
  - `handlers.generateWaiterLoginQr(request)`
  - `handlers.getWaiterLoginQr(request)`
  - `handlers.revokeWaiterLoginQr(request)`
  - `handlers.exchangeWaiterLoginQr(request)`
  - `exports.generateWaiterLoginQr`, `exports.getWaiterLoginQr`, `exports.revokeWaiterLoginQr`, `exports.exchangeWaiterLoginQr`

- [ ] **Step 1: Write failing handler tests**

Append to `functions/__tests__/waiter-login-qr.test.js`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test functions/__tests__/waiter-login-qr.test.js`

Expected: FAIL with `createWaiterLoginQrHandlers is not a function`

- [ ] **Step 3: Implement handlers**

In `functions/auth/waiter-login-qr.js`, keep Task 1 helpers and add:

```js
function nowIsoDefault() {
  return new Date().toISOString();
}

function callerIp(request) {
  const forwarded = String(request.rawRequest?.headers?.['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  return forwarded || String(request.rawRequest?.ip || '0.0.0.0');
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
    const member = memberSnap.exists ? memberSnap.data() || {} : null;
    if (member && member.active === false) {
      throw new HttpsError('failed-precondition', 'Member cannot use waiter QR');
    }
    let role = member?.role ? String(member.role) : null;
    let permissions = memberPermissions(member);
    if (!member) {
      const user = await auth.getUser(uid);
      const claims = user.customClaims || {};
      if (String(claims.enterpriseId || '') !== enterpriseId) {
        throw new HttpsError('failed-precondition', 'Member cannot use waiter QR');
      }
      role = String(claims.role || '');
      permissions = null;
    }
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
    if (!enterpriseId || !uid || enterpriseId.includes('.') || uid.includes('.')) {
      throw new HttpsError('invalid-argument', 'enterpriseId and uid are required');
    }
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
    if (!enterpriseId || !uid) {
      throw new HttpsError('invalid-argument', 'enterpriseId and uid are required');
    }
    assertQrManager(request, enterpriseId);
    if (!secret) {
      throw new HttpsError('failed-precondition', 'QR secret missing');
    }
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
    if (!enterpriseId || !uid) {
      throw new HttpsError('invalid-argument', 'enterpriseId and uid are required');
    }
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
    } catch {
      throw new HttpsError('permission-denied', 'Invalid QR');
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
```

In `functions/index.js`, after `const userSwitch = require('./auth/user-switch');`:

```js
const waiterLoginQr = require('./auth/waiter-login-qr');
```

After the other `exports.* = onCall` member functions, add:

```js
exports.generateWaiterLoginQr = onCall(async (request) =>
  waiterLoginQr.handlers.generateWaiterLoginQr(request)
);
exports.getWaiterLoginQr = onCall(async (request) => waiterLoginQr.handlers.getWaiterLoginQr(request));
exports.revokeWaiterLoginQr = onCall(async (request) =>
  waiterLoginQr.handlers.revokeWaiterLoginQr(request)
);
exports.exchangeWaiterLoginQr = onCall(async (request) =>
  waiterLoginQr.handlers.exchangeWaiterLoginQr(request)
);
```

`exchangeWaiterLoginQr` stays unauthenticated. Do not add it to `ERP_ACTION_HANDLERS`.

Local emulator: put `WAITER_LOGIN_QR_HMAC_SECRET` in the Functions env. Do not commit the value.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test functions/__tests__/waiter-login-qr.test.js && node --check functions/auth/waiter-login-qr.js && node --check functions/index.js`

Expected: PASS. Handler tests included. Syntax OK.

- [ ] **Step 5: Commit**

Skip unless the user asked to commit.

---

### Task 4: Wrappers CRM e i18n

**Files:**
- Modify: `src/api/firestore/platform.ts`
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Consumes: `call()` already in `platform.ts`
- Produces:
  - `generateWaiterLoginQr({ enterpriseId, uid, rotate? }) => Promise<{ exists: true, payload: string }>`
  - `getWaiterLoginQr({ enterpriseId, uid }) => Promise<{ exists: boolean, payload?: string }>`
  - `revokeWaiterLoginQr({ enterpriseId, uid }) => Promise<{ revoked: true }>`

- [ ] **Step 1: Add wrappers at the end of `src/api/firestore/platform.ts`**

```ts
export function generateWaiterLoginQr(input: {
  enterpriseId: string;
  uid: string;
  rotate?: boolean;
}) {
  return call<typeof input, { exists: true; payload: string }>('generateWaiterLoginQr', input);
}

export function getWaiterLoginQr(input: { enterpriseId: string; uid: string }) {
  return call<typeof input, { exists: boolean; payload?: string }>('getWaiterLoginQr', input);
}

export function revokeWaiterLoginQr(input: { enterpriseId: string; uid: string }) {
  return call<typeof input, { revoked: true }>('revokeWaiterLoginQr', input);
}
```

- [ ] **Step 2: Add CRM copy**

In `src/locales/langs/pt/common.json`, add a top-level `team` object:

```json
  "team": {
    "qr": {
      "menu": "QR do app",
      "title": "QR de acesso · {{name}}",
      "generate": "Gerar",
      "regenerate": "Regenerar",
      "revoke": "Revogar",
      "empty": "Este colaborador ainda não tem QR. Gere para mostrar o crachá.",
      "confirmRegenerate": "O QR atual deixa de entrar. Quem já está logado continua.",
      "confirmRevoke": "O QR deixa de entrar. Quem já está logado continua.",
      "denied": "Não foi possível atualizar o QR."
    }
  }
```

English:

```json
  "team": {
    "qr": {
      "menu": "App QR",
      "title": "Access QR · {{name}}",
      "generate": "Generate",
      "regenerate": "Regenerate",
      "revoke": "Revoke",
      "empty": "This collaborator has no QR yet. Generate one to show the badge.",
      "confirmRegenerate": "The current QR will stop signing in. People already logged in stay in.",
      "confirmRevoke": "The QR will stop signing in. People already logged in stay in.",
      "denied": "Could not update the QR."
    }
  }
```

Spanish:

```json
  "team": {
    "qr": {
      "menu": "QR de la app",
      "title": "QR de acceso · {{name}}",
      "generate": "Generar",
      "regenerate": "Regenerar",
      "revoke": "Revocar",
      "empty": "Este colaborador aún no tiene QR. Genérelo para mostrar la credencial.",
      "confirmRegenerate": "El QR actual dejará de entrar. Quien ya inició sesión permanece.",
      "confirmRevoke": "El QR dejará de entrar. Quien ya inició sesión permanece.",
      "denied": "No se pudo actualizar el QR."
    }
  }
```

Keep JSON valid. Place `team` next to other root keys.

- [ ] **Step 3: Typecheck CRM wrappers**

Run: `./node_modules/.bin/eslint --fix src/api/firestore/platform.ts && ./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/platform.ts && ./node_modules/.bin/tsc --noEmit`

Expected: exit 0

- [ ] **Step 4: Commit**

Skip unless the user asked to commit.

---

### Task 5: Diálogo e menu da lista de equipe

**Files:**
- Create: `src/sections/team/waiter-login-qr-dialog.tsx`
- Modify: `src/sections/team/team-table-row.tsx`
- Modify: `src/sections/team/view/team-list-view.tsx`

**Interfaces:**
- Consumes: `getWaiterLoginQr`, `generateWaiterLoginQr`, `revokeWaiterLoginQr`, `canAccessWaiterApp` from `@erp/core`, `QRCodeSVG`, `ConfirmDialog`
- Produces: diálogo aberto pela linha elegível

- [ ] **Step 1: Create the dialog**

Create `src/sections/team/waiter-login-qr-dialog.tsx`:

```tsx
import type { TeamMember } from 'src/api/firestore/members';

import { QRCodeSVG } from 'qrcode.react';
import { useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { getFirebaseErrorMessage } from 'src/utils/firebase-error';

import { useTranslate } from 'src/locales';
import {
  getWaiterLoginQr,
  revokeWaiterLoginQr,
  generateWaiterLoginQr,
} from 'src/api/firestore/platform';

import { toast } from 'src/components/snackbar';
import { ConfirmDialog } from 'src/components/custom-dialog';

// ----------------------------------------------------------------------

type Props = {
  open: boolean;
  member: TeamMember | null;
  enterpriseId: string;
  onClose: () => void;
};

export function WaiterLoginQrDialog({ open, member, enterpriseId, onClose }: Props) {
  const { t } = useTranslate('common');
  const [loading, setLoading] = useState(false);
  const [payload, setPayload] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'rotate' | 'revoke' | null>(null);

  const memberName = member?.displayName || member?.email.split('@')[0] || '';

  const load = useCallback(async () => {
    if (!member) return;
    setLoading(true);
    try {
      const result = await getWaiterLoginQr({ enterpriseId, uid: member.uid });
      setPayload(result.exists && result.payload ? result.payload : null);
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, t('team.qr.denied')));
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }, [enterpriseId, member, t]);

  useEffect(() => {
    if (open && member) {
      void load();
    } else {
      setPayload(null);
      setConfirm(null);
    }
  }, [load, member, open]);

  const handleGenerate = async (rotate: boolean) => {
    if (!member) return;
    setLoading(true);
    try {
      const result = await generateWaiterLoginQr({
        enterpriseId,
        uid: member.uid,
        rotate,
      });
      setPayload(result.payload);
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, t('team.qr.denied')));
    } finally {
      setLoading(false);
      setConfirm(null);
    }
  };

  const handleRevoke = async () => {
    if (!member) return;
    setLoading(true);
    try {
      await revokeWaiterLoginQr({ enterpriseId, uid: member.uid });
      setPayload(null);
    } catch (error) {
      toast.error(getFirebaseErrorMessage(error, t('team.qr.denied')));
    } finally {
      setLoading(false);
      setConfirm(null);
    }
  };

  return (
    <>
      <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
        <DialogTitle>{t('team.qr.title', { name: memberName })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} alignItems="center" sx={{ pt: 1 }}>
            {payload ? (
              <Box sx={{ p: 1, bgcolor: 'common.white' }}>
                <QRCodeSVG value={payload} size={184} includeMargin={false} />
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
                {t('team.qr.empty')}
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          {payload ? (
            <>
              <Button color="inherit" onClick={() => setConfirm('revoke')} disabled={loading}>
                {t('team.qr.revoke')}
              </Button>
              <LoadingButton
                variant="contained"
                loading={loading}
                onClick={() => setConfirm('rotate')}
              >
                {t('team.qr.regenerate')}
              </LoadingButton>
            </>
          ) : (
            <LoadingButton variant="contained" loading={loading} onClick={() => void handleGenerate(false)}>
              {t('team.qr.generate')}
            </LoadingButton>
          )}
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === 'revoke' ? t('team.qr.revoke') : t('team.qr.regenerate')}
        content={confirm === 'revoke' ? t('team.qr.confirmRevoke') : t('team.qr.confirmRegenerate')}
        action={
          <LoadingButton
            variant="contained"
            color={confirm === 'revoke' ? 'error' : 'primary'}
            loading={loading}
            onClick={() => {
              if (confirm === 'revoke') void handleRevoke();
              else void handleGenerate(true);
            }}
          >
            {confirm === 'revoke' ? t('team.qr.revoke') : t('team.qr.regenerate')}
          </LoadingButton>
        }
      />
    </>
  );
}
```

If `t('team.qr.title', { name })` does not interpolate in this i18n setup, use `` `${t('team.qr.title')} ${memberName}` `` only after checking `useTranslate`. Prefer the interpolation form already used in CRM (`{{name}}`).

- [ ] **Step 2: Add the row action**

In `src/sections/team/team-table-row.tsx`:

- Import `canAccessWaiterApp` from `@erp/core`
- Import `useTranslate` from `src/locales`
- Add prop `onOpenQr: () => void`
- Compute `const canQr = row.active && canAccessWaiterApp(row.role, row.permissions);`
- Inside the popover, before permissions, render when `canQr`:

```tsx
          {canQr && (
            <MenuItem
              onClick={() => {
                popover.onClose();
                onOpenQr();
              }}
            >
              <Iconify icon="mdi:qrcode" />
              {t('team.qr.menu')}
            </MenuItem>
          )}
```

- [ ] **Step 3: Wire the list view**

In `team-list-view.tsx`:

- Import `WaiterLoginQrDialog`
- State: `const [qrMember, setQrMember] = useState<TeamMember | null>(null);`
- Pass `onOpenQr={() => setQrMember(row)}`
- Render:

```tsx
      <WaiterLoginQrDialog
        open={Boolean(qrMember)}
        member={qrMember}
        enterpriseId={enterpriseId || ''}
        onClose={() => setQrMember(null)}
      />
```

If `enterpriseId` is missing, do not open a successful generate; the Function will reject.

- [ ] **Step 4: Lint and typecheck CRM files**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/team/waiter-login-qr-dialog.tsx src/sections/team/team-table-row.tsx src/sections/team/view/team-list-view.tsx src/api/firestore/platform.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/team/waiter-login-qr-dialog.tsx src/sections/team/team-table-row.tsx src/sections/team/view/team-list-view.tsx src/api/firestore/platform.ts
./node_modules/.bin/tsc --noEmit
```

Expected: exit 0, zero warnings

- [ ] **Step 5: Commit**

Skip unless the user asked to commit.

---

### Task 6: Parse do payload no app

**Files:**
- Create: `app/src/lib/waiter-login-qr.ts`
- Create: `app/src/lib/waiter-login-qr.test.ts`
- Modify: `app/src/locales/pt.json`
- Modify: `app/src/locales/en.json`
- Modify: `app/src/locales/es.json`

**Interfaces:**
- Consumes: nothing from Firebase
- Produces: `parseWaiterLoginQrPayload(payload: string): { enterpriseId: string; uid: string; version: number } | null`

The app does **not** verify HMAC. It only checks format, then sends the raw payload to the Function.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';

import { parseWaiterLoginQrPayload } from './waiter-login-qr';

describe('parseWaiterLoginQrPayload', () => {
  it('accepts a well formed badge', () => {
    expect(parseWaiterLoginQrPayload('W1.loja-1.UidABC.1.abcDEF_-')).toEqual({
      enterpriseId: 'loja-1',
      uid: 'UidABC',
      version: 1,
    });
  });

  it('rejects product barcodes and broken versions', () => {
    expect(parseWaiterLoginQrPayload('7891234567890')).toBeNull();
    expect(parseWaiterLoginQrPayload('W1.loja-1.UidABC.0.abc')).toBeNull();
    expect(parseWaiterLoginQrPayload('W1.loja-1.UidABC.01.abc')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run app/src/lib/waiter-login-qr.test.ts`

Expected: FAIL, module not found

- [ ] **Step 3: Implement parse and i18n**

`app/src/lib/waiter-login-qr.ts`:

```ts
export type WaiterLoginQrPayload = {
  enterpriseId: string;
  uid: string;
  version: number;
};

export function parseWaiterLoginQrPayload(payload: string): WaiterLoginQrPayload | null {
  const raw = payload.trim();
  const parts = raw.split('.');
  if (parts.length !== 5) return null;
  const [prefix, enterpriseId, uid, versionRaw, hmac] = parts;
  if (prefix !== 'W1') return null;
  if (!enterpriseId || !uid) return null;
  if (!/^[1-9][0-9]*$/.test(versionRaw)) return null;
  if (!hmac || !/^[A-Za-z0-9_-]+$/.test(hmac)) return null;
  return { enterpriseId, uid, version: Number(versionRaw) };
}
```

Add to `app/src/locales/pt.json`:

```json
  "login.qrSubmit": "Entrar com QR",
  "login.qrTitle": "Ler QR de acesso",
  "login.qrHint": "Aponte a câmera para o QR gerado na lista de equipe.",
  "login.qrClose": "Fechar",
  "login.qrInvalid": "QR inválido ou sem acesso.",
  "login.qrFailed": "Não foi possível entrar com o QR.",
  "login.qrPermission": "Precisamos da câmera para ler o QR.",
  "login.qrPermissionDenied": "Sem câmera, entre com e-mail e senha.",
  "login.qrPermissionGrant": "Permitir câmera"
```

English:

```json
  "login.qrSubmit": "Sign in with QR",
  "login.qrTitle": "Scan access QR",
  "login.qrHint": "Point the camera at the QR generated in the team list.",
  "login.qrClose": "Close",
  "login.qrInvalid": "Invalid QR or no access.",
  "login.qrFailed": "Could not sign in with the QR.",
  "login.qrPermission": "Camera access is needed to read the QR.",
  "login.qrPermissionDenied": "Without the camera, sign in with email and password.",
  "login.qrPermissionGrant": "Allow camera"
```

Spanish:

```json
  "login.qrSubmit": "Entrar con QR",
  "login.qrTitle": "Leer QR de acceso",
  "login.qrHint": "Apunte la cámara al QR generado en la lista de equipo.",
  "login.qrClose": "Cerrar",
  "login.qrInvalid": "QR inválido o sin acceso.",
  "login.qrFailed": "No fue posible entrar con el QR.",
  "login.qrPermission": "Necesitamos la cámara para leer el QR.",
  "login.qrPermissionDenied": "Sin cámara, entre con correo y contraseña.",
  "login.qrPermissionGrant": "Permitir cámara"
```

`login.error.tooManyRequests` already exists. Reuse it.

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run app/src/lib/waiter-login-qr.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

Skip unless the user asked to commit.

---

### Task 7: Login, sessão e câmera

**Files:**
- Modify: `app/src/auth/session.tsx`
- Modify: `app/src/app/login.tsx`
- Create: `app/src/app/login-qr-scan.tsx`
- Modify: `app/src/app/_layout.tsx`

**Interfaces:**
- Consumes: `parseWaiterLoginQrPayload`, `functions` from `@/lib/firebase`, `httpsCallable`, `signInWithCustomToken`
- Produces: `signInWithQrToken(customToken: string): Promise<void>` on `WaiterSession`

- [ ] **Step 1: Extend session**

In `session.tsx`:

```ts
import {
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
```

Add to `WaiterSession`:

```ts
  signInWithQrToken: (customToken: string) => Promise<void>;
```

```ts
  const signInWithQrToken = useCallback(async (customToken: string) => {
    await signInWithCustomToken(auth, customToken);
  }, []);
```

Include `signInWithQrToken` in the context value and dependency array.

- [ ] **Step 2: Add the login button**

In `login.tsx`, after the **Entrar** button:

```tsx
          <Button
            label={t('login.qrSubmit')}
            onPress={() => router.push('/login-qr-scan')}
            variant="outlined"
            disabled={submitting}
          />
```

- [ ] **Step 3: Create the scan screen**

Create `app/src/app/login-qr-scan.tsx`:

```tsx
import type { LocaleKey } from '@/i18n';

import { CameraView, useCameraPermissions } from 'expo-camera';
import { Redirect, useRouter } from 'expo-router';
import { httpsCallable } from 'firebase/functions';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Alert, Button, Icon, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';
import { useWaiterSession } from '@/auth/session';
import { functions } from '@/lib/firebase';
import { parseWaiterLoginQrPayload } from '@/lib/waiter-login-qr';

function classifyQrError(err: unknown): LocaleKey {
  const message = err instanceof Error ? err.message : String(err ?? '');
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
  if (code.includes('resource-exhausted') || message.includes('resource-exhausted')) {
    return 'login.error.tooManyRequests';
  }
  if (code.includes('permission-denied') || message.includes('permission-denied')) {
    return 'login.qrInvalid';
  }
  return 'login.qrFailed';
}

export default function LoginQrScanScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const { user, loading, blocked, signInWithQrToken } = useWaiterSession();
  const [permission, requestPermission] = useCameraPermissions();
  const [errorKey, setErrorKey] = useState<LocaleKey | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!permission) return;
    if (!permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [permission, requestPermission]);

  useEffect(() => {
    if (!loading && user) {
      router.replace(blocked ? '/blocked' : '/(app)');
    }
  }, [blocked, loading, router, user]);

  const close = useCallback(() => {
    router.replace('/login');
  }, [router]);

  const onCode = useCallback(
    async (data: string) => {
      if (busyRef.current) return;
      const parsed = parseWaiterLoginQrPayload(data);
      if (!parsed) {
        setErrorKey('login.qrInvalid');
        return;
      }
      busyRef.current = true;
      setErrorKey(null);
      try {
        const exchange = httpsCallable<{ payload: string }, { customToken: string }>(
          functions,
          'exchangeWaiterLoginQr'
        );
        const result = await exchange({ payload: data.trim() });
        await signInWithQrToken(result.data.customToken);
      } catch (err) {
        setErrorKey(classifyQrError(err));
        busyRef.current = false;
      }
    },
    [signInWithQrToken]
  );

  if (!loading && user) {
    return <Redirect href={blocked ? '/blocked' : '/(app)'} />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.background.default }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: tokens.spacing.unit * 2,
          minHeight: tokens.touch.min,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text variant="h6">{t('login.qrTitle')}</Text>
          <Text variant="body2">{t('login.qrHint')}</Text>
        </View>
        <Pressable
          accessibilityLabel={t('login.qrClose')}
          accessibilityRole="button"
          onPress={close}
          style={{ minHeight: tokens.touch.min, minWidth: tokens.touch.min, justifyContent: 'center' }}
        >
          <Icon color={color.text.secondary} name="close" size={24} />
        </Pressable>
      </View>

      {permission?.granted ? (
        <CameraView
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          facing="back"
          onBarcodeScanned={({ data }) => {
            void onCode(data);
          }}
          style={{ flex: 1 }}
        />
      ) : (
        <View style={{ padding: tokens.spacing.unit * 3, gap: tokens.spacing.unit * 2 }}>
          <Text variant="body1">
            {permission?.canAskAgain === false
              ? t('login.qrPermissionDenied')
              : t('login.qrPermission')}
          </Text>
          {permission?.canAskAgain !== false ? (
            <Button label={t('login.qrPermissionGrant')} onPress={() => void requestPermission()} />
          ) : null}
          <Button label={t('login.qrClose')} variant="outlined" onPress={close} />
        </View>
      )}

      {errorKey ? (
        <View style={{ padding: tokens.spacing.unit * 2 }}>
          <Alert severity="error">{t(errorKey)}</Alert>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

void StyleSheet;
```

Remove the unused `StyleSheet` import in the real file. Keep camera full screen. No cart. No manual field. Do not log `data` or `customToken`. After a failed exchange, `busyRef` returns to false so the waiter can scan again.

- [ ] **Step 4: Register the route**

In `app/src/app/_layout.tsx`, next to `pos-scan`:

```tsx
              <Stack.Screen
                name="login-qr-scan"
                options={{
                  animation: 'default',
                  presentation: 'fullScreenModal',
                }}
              />
```

- [ ] **Step 5: Lint and typecheck app**

Run in `app/`:

```bash
npx eslint --fix src/auth/session.tsx src/app/login.tsx src/app/login-qr-scan.tsx src/app/_layout.tsx src/lib/waiter-login-qr.ts src/lib/waiter-login-qr.test.ts
npx eslint --max-warnings=0 src/auth/session.tsx src/app/login.tsx src/app/login-qr-scan.tsx src/app/_layout.tsx src/lib/waiter-login-qr.ts src/lib/waiter-login-qr.test.ts
npx tsc --noEmit
```

Expected: exit 0

- [ ] **Step 6: Commit**

Skip unless the user asked to commit.

---

### Task 8: Verificação final

**Files:**
- Modify: none unless a previous task left lint/tsc failing

**Interfaces:**
- Consumes: all previous tasks
- Produces: evidence list with PASS / FAIL / `not-run`

- [ ] **Step 1: Re-run automated checks**

```bash
node --test functions/__tests__/waiter-login-qr.test.js
yarn vitest run app/src/lib/waiter-login-qr.test.ts
```

Root CRM files from Tasks 4–5: eslint `--max-warnings=0` and `tsc --noEmit`.

App files from Tasks 6–7: eslint `--max-warnings=0` and `npx tsc --noEmit` in `app/`.

- [ ] **Step 2: Simulator smoke on iPhone 17 Pro Max**

- Login shows **Entrar com QR** below Entrar
- Tap opens full-screen camera
- Close returns to login; password still works
- Light and dark
- Real scan: only with a generated CRM badge and Functions secret; otherwise `not-run`
- Rotate and reject old QR: same rule
- Android: `not-run` without emulator
- Rules client deny: `not-run` until emulator suite exists

- [ ] **Step 3: Commit**

Skip unless the user asked to commit.

## Spec coverage

| Spec item | Task |
|-----------|------|
| HMAC payload + secret fail closed | 1, 3 |
| Collection deny | 2 |
| generate/get/revoke/exchange + rate limit | 3 |
| Eligibility `canAccessWaiterApp` | 1, 3, 5 |
| CRM dialog generate/view/rotate/revoke | 4, 5 |
| App button + full-screen QR camera | 6, 7 |
| Password login remains | 7 |
| i18n pt/en/es | 4, 6 |
| No print, no session kick, no manual payload | 5, 7 |
