# Conta pública da mesa, reivindicação e taxa de 10% Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Conta pública da mesa mostra só a comanda do solicitante, autorizada por telefone ou token do navegador; o garçom exige nome e telefone mascarado; o Parcial da vitrine inclui 10% quando a taxa padrão está ligada.

**Architecture:** Helpers puros em `functions/online-orders-domain.js` decidem match, lista reivindicável e totais com taxa. `getPublicOrderStatus` autoriza a leitura e executa `claimTableSession`. `placeOnlineOrder` de mesa junta sessão só por telefone e devolve `claimToken`. A vitrine guarda `{ firstName, phone, claimToken }`. App e CRM recusam comanda sem telefone completo.

**Tech Stack:** Cloud Functions v2 (`onCall`), Firestore Admin SDK, `crypto` Node, React 18 + MUI, Zod, Expo app, Vitest na raiz, `node --test` em `functions/`.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-31-public-table-session-claim-design.md`
- Function é a única porta pública. Navegador da mesa não lê `tableSessions` nem `onlineOrders`
- Cliente vê só a própria comanda
- Nome + telefone completo (10 ou 11 dígitos) no cliente e no garçom (app e CRM)
- Máscara `formatPhoneBr`: `(11) 99999-9999` ou `(11) 9999-9999`. Persistência em dígitos
- Comanda aberta sem telefone = `unclaimed`. Lista + escolha + primeiro ganha
- Pedido QR junta sessão só por telefone. Sem atalho por nome
- Acesso posterior: telefone da sessão **ou** `claimToken`
- Token: 24 bytes `base64url`. Firestore só SHA-256 hex. Token em claro só na resposta e no `localStorage`
- Parcial da vitrine = total com 10% (`computeTableSessionTotals`, `includeServiceFee: true`). Checkbox de pagamento não altera o Parcial
- `session.subtotal` / `session.total` públicos continuam soma dos pedidos, sem taxa
- PDV: telefone continua opcional
- Sem OTP, sem push, sem baixa de `pronto`
- Rate limit Firestore IP+slug: status 40/min; claim 8/10 min. Estouro `resource-exhausted`
- i18n `pt`/`en`/`es`. Feedback padrão em português
- Web: `./node_modules/.bin/eslint --fix`, `--max-warnings=0`, `./node_modules/.bin/tsc --noEmit` nos `.ts`/`.tsx` tocados
- App: `npx eslint --max-warnings=0` e `npx tsc --noEmit` em `app/`
- Testes Function: `node --test functions/online-orders-domain.test.cjs`
- Testes web/app: `yarn vitest run <arquivo>`
- Commit só quando o usuário pedir
- Smoke produção sem deploy da Function = `not-run`. Proibido PASS falso
- Não logar token, telefone completo ou PII
- Não misturar commit com alert-loop / infinity-chrome sem o usuário pedir

## File map

| File | Responsibility |
|------|----------------|
| `functions/online-orders-domain.js` | Dígitos, match, unclaimed, claim check, taxa pública, hash |
| `functions/online-orders-domain.test.cjs` | Casos da spec §9 |
| `functions/online-orders.js` | Status, claim, QR join, rate limit, mint token |
| `packages/erp-core/src/tables.ts` | `claimedAt?`, `claimedBy?` |
| `src/api/firestore/online-orders.ts` | CF client + tipos públicos |
| `src/api/firestore/tables.ts` | Recusa telefone incompleto |
| `src/sections/public-store/public-store-validation.ts` | Schema do diálogo de reivindicação |
| `src/sections/public-store/public-table-claim-dialog.tsx` | Nome, telefone, lista, reivindicar |
| `src/sections/public-store/view/public-storefront-view.tsx` | Storage, poll, Parcial + 10%, abre diálogo |
| `src/sections/public-store/public-table-order-dialog.tsx` | Persistir token após pedido |
| `src/sections/pos/tables/table-session-drawer.tsx` | Telefone obrigatório |
| `src/sections/pos/tables/view/tables-management-view.tsx` | Pedir telefone se sessão antiga sem número |
| `app/src/lib/phone-br.ts` | Máscara igual ao CRM |
| `app/src/app/open-comanda.tsx` | Telefone obrigatório mascarado |
| `app/src/api/tables.ts` | Recusa telefone incompleto |
| `app/src/app/table-menu.tsx` | Bloqueia envio sem telefone na sessão |
| `app/src/app/(app)/table/[tableId].tsx` | Telefone mascarado |
| `src/locales/langs/{pt,en,es}/common.json` | Copy pública |
| `app/src/locales/{pt,en,es}.json` | Copy do app |

---

### Task 1: Domínio puro de match, claim e taxa

**Files:**
- Modify: `functions/online-orders-domain.js`
- Modify: `functions/online-orders-domain.test.cjs`

**Interfaces:**
- Consumes: `roundMoney` já exportado em `online-orders-domain.js`
- Produces:
  - `phoneDigits(val: unknown): string`
  - `isCompleteTablePhone(val: unknown): boolean`
  - `phonesMatch(a: unknown, b: unknown): boolean`
  - `hashClaimToken(token: string): string`
  - `isUnclaimedOpenSession(session: { status?: string; customerPhone?: string }): boolean`
  - `matchPublicTableSession(sessions: PublicSessionLike[], input: { customerPhone?: string; claimTokenHash?: string }): PublicSessionLike | null`
  - `listClaimableSessions(sessions: PublicSessionLike[]): { id: string; customerName: string; orderCount: number }[]`
  - `evaluateClaimAttempt(input: { session: PublicSessionLike | null; tableId: string; customerName: string; customerPhone: string; openSessions: PublicSessionLike[] }): { ok: true } | { ok: false; code: 'invalid-argument' | 'not-found' | 'already-exists' | 'phone-owns-other' }`
  - `matchTableSessionForQrOrder(openSessions: PublicSessionLike[], customerPhone: string): PublicSessionLike | null`
  - `publicTableChargeTotals(subtotal: number): { subtotal: number; serviceFeeAmount: number; total: number }`
  - `PublicSessionLike = { id: string; tableId?: string; status?: string; customerName?: string; customerPhone?: string; claimTokenHash?: string; orderIds?: string[] }`

- [ ] **Step 1: Write the failing tests**

Append to `functions/online-orders-domain.test.cjs`:

```js
const {
  phoneDigits,
  isCompleteTablePhone,
  phonesMatch,
  hashClaimToken,
  matchPublicTableSession,
  listClaimableSessions,
  evaluateClaimAttempt,
  matchTableSessionForQrOrder,
  publicTableChargeTotals,
} = require('./online-orders-domain');

test('public table status without phone and token matches nothing', () => {
  const sessions = [
    { id: 's1', status: 'open', customerPhone: '91988887777', claimTokenHash: 'abc' },
  ];
  assert.equal(matchPublicTableSession(sessions, {}), null);
});

test('public table status matches phone of that comanda only', () => {
  const sessions = [
    { id: 'a', status: 'open', customerPhone: '91988887777' },
    { id: 'b', status: 'open', customerPhone: '91977776666' },
  ];
  assert.equal(matchPublicTableSession(sessions, { customerPhone: '(91) 98888-7777' }).id, 'a');
});

test('public table status matches claim token hash', () => {
  const hash = hashClaimToken('token-a');
  const sessions = [{ id: 'a', status: 'open', claimTokenHash: hash, customerPhone: '91988887777' }];
  assert.equal(matchPublicTableSession(sessions, { claimTokenHash: hash }).id, 'a');
  assert.equal(matchPublicTableSession(sessions, { claimTokenHash: hashClaimToken('other') }), null);
});

test('claimable list hides sessions that already have a phone', () => {
  const rows = listClaimableSessions([
    { id: 'u', status: 'open', customerName: 'Joao', orderIds: ['o1'] },
    { id: 'p', status: 'open', customerName: 'Maria', customerPhone: '91988887777', orderIds: [] },
  ]);
  assert.deepEqual(rows, [{ id: 'u', customerName: 'Joao', orderCount: 1 }]);
});

test('claim succeeds for unclaimed session and second claim is already-exists', () => {
  const session = { id: 'u', tableId: 't1', status: 'open', customerName: 'Joao' };
  assert.deepEqual(
    evaluateClaimAttempt({
      session,
      tableId: 't1',
      customerName: 'Joao',
      customerPhone: '91988887777',
      openSessions: [session],
    }),
    { ok: true }
  );
  assert.deepEqual(
    evaluateClaimAttempt({
      session: { ...session, customerPhone: '91988887777', claimTokenHash: 'x' },
      tableId: 't1',
      customerName: 'Joao',
      customerPhone: '91977776666',
      openSessions: [],
    }),
    { ok: false, code: 'already-exists' }
  );
});

test('QR order matches only by phone, never by name alone', () => {
  const openSessions = [{ id: 's1', status: 'open', customerName: 'Joao' }];
  assert.equal(matchTableSessionForQrOrder(openSessions, '91988887777'), null);
  assert.equal(
    matchTableSessionForQrOrder(
      [{ id: 's1', status: 'open', customerName: 'Joao', customerPhone: '91988887777' }],
      '(91) 98888-7777'
    ).id,
    's1'
  );
});

test('public charge totals add 10 percent', () => {
  assert.deepEqual(publicTableChargeTotals(83.6), {
    subtotal: 83.6,
    serviceFeeAmount: 8.36,
    total: 91.96,
  });
});

test('complete table phone accepts 10 or 11 digits', () => {
  assert.equal(isCompleteTablePhone('(91) 8888-7777'), true);
  assert.equal(isCompleteTablePhone('(91) 98888-7777'), true);
  assert.equal(isCompleteTablePhone('1199'), false);
  assert.equal(phoneDigits('(91) 98888-7777'), '91988887777');
  assert.equal(phonesMatch('91988887777', '5591988887777'), true);
});
```

Keep the existing requires at the top of the test file; merge the new names into the existing destructure.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test functions/online-orders-domain.test.cjs`

Expected: FAIL because the new exports are not defined.

- [ ] **Step 3: Implement the domain helpers**

Add to `functions/online-orders-domain.js` (keep existing helpers). Use Node `crypto`:

```js
const crypto = require('crypto');

function phoneDigits(val) {
  return String(val || '').replace(/\D/g, '');
}

function isCompleteTablePhone(val) {
  const d = phoneDigits(val);
  return d.length === 10 || d.length === 11;
}

function phonesMatch(a, b) {
  const da = phoneDigits(a);
  const dbVal = phoneDigits(b);
  if (da.length < 10 || dbVal.length < 10) return false;
  if (da === dbVal) return true;
  if (da.slice(-11) === dbVal.slice(-11)) return true;
  return da.slice(-10) === dbVal.slice(-10);
}

function hashClaimToken(token) {
  return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

function isUnclaimedOpenSession(session) {
  return String(session?.status || '') === 'open' && !isCompleteTablePhone(session?.customerPhone);
}

function matchPublicTableSession(sessions, input) {
  const open = (sessions || []).filter((s) => String(s.status || '') === 'open');
  const claimTokenHash = String(input?.claimTokenHash || '');
  if (claimTokenHash) {
    const byToken = open.find((s) => s.claimTokenHash && s.claimTokenHash === claimTokenHash);
    if (byToken) return byToken;
  }
  if (isCompleteTablePhone(input?.customerPhone)) {
    return open.find((s) => phonesMatch(s.customerPhone, input.customerPhone)) || null;
  }
  return null;
}

function listClaimableSessions(sessions) {
  return (sessions || []).filter(isUnclaimedOpenSession).map((s) => ({
    id: String(s.id || ''),
    customerName: String(s.customerName || ''),
    orderCount: Array.isArray(s.orderIds) ? s.orderIds.length : Number(s.orderCount || 0),
  }));
}

function evaluateClaimAttempt({ session, tableId, customerName, customerPhone, openSessions }) {
  if (!String(customerName || '').trim() || !isCompleteTablePhone(customerPhone)) {
    return { ok: false, code: 'invalid-argument' };
  }
  if (!session || String(session.status || '') !== 'open' || String(session.tableId || '') !== String(tableId || '')) {
    return { ok: false, code: 'not-found' };
  }
  if (!isUnclaimedOpenSession(session) || session.claimTokenHash) {
    return { ok: false, code: 'already-exists' };
  }
  const ownsOther = (openSessions || []).some(
    (s) => s.id !== session.id && String(s.status || '') === 'open' && phonesMatch(s.customerPhone, customerPhone)
  );
  if (ownsOther) return { ok: false, code: 'phone-owns-other' };
  return { ok: true };
}

function matchTableSessionForQrOrder(openSessions, customerPhone) {
  if (!isCompleteTablePhone(customerPhone)) return null;
  return (
    (openSessions || []).find(
      (s) => String(s.status || '') === 'open' && phonesMatch(s.customerPhone, customerPhone)
    ) || null
  );
}

function publicTableChargeTotals(subtotal) {
  const safeSubtotal = roundMoney(subtotal);
  const serviceFeeAmount = roundMoney(safeSubtotal * 0.1);
  return {
    subtotal: safeSubtotal,
    serviceFeeAmount,
    total: roundMoney(safeSubtotal + serviceFeeAmount),
  };
}
```

Export every new function from `module.exports`.

In `functions/online-orders.js`, keep local `phoneDigits` / `phonesMatch` for now **or** switch those call sites to the domain exports in Task 2. Task 1 only changes the domain file + tests.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test functions/online-orders-domain.test.cjs`

Expected: PASS, including the old tests.

- [ ] **Step 5: Commit**

Skip unless the user asks.

---

### Task 2: Function status, claim, QR e rate limit

**Files:**
- Modify: `functions/online-orders.js` (`loadPublicTableStatus`, `placeOnlineOrderInternal` table branch, `exports.getPublicOrderStatus`, `placeOnlineOrderInternal` return)

**Interfaces:**
- Consumes: all Task 1 exports
- Produces:
  - Status response `{ tableStatus: { table, session, orders, claimableSessions?, claimToken? } }`
  - `action: 'claimTableSession'` → `{ tableStatus, claimToken }`
  - `placeOnlineOrder` table return `{ orderId, code, claimToken? }`
  - Rate limit helper `assertPublicTableRateLimit({ ip, slug, kind: 'status' | 'claim' })`

- [ ] **Step 1: Confirm Task 1 tests still pass before wiring**

Run: `node --test functions/online-orders-domain.test.cjs`

Expected: PASS. `loadPublicTableStatus` must call `matchPublicTableSession`; it must not keep a name-only fallback.

- [ ] **Step 2: Add rate-limit helper and token mint in `functions/online-orders.js`**

Near the other helpers:

```js
const crypto = require('crypto');
const {
  phoneDigits: domainPhoneDigits,
  isCompleteTablePhone,
  phonesMatch: domainPhonesMatch,
  hashClaimToken,
  matchPublicTableSession,
  listClaimableSessions,
  evaluateClaimAttempt,
  matchTableSessionForQrOrder,
} = require('./online-orders-domain');

function mintClaimToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function callerIp(request) {
  const forwarded = String(request.rawRequest?.headers?.['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  return forwarded || String(request.rawRequest?.ip || '0.0.0.0');
}

async function assertPublicTableRateLimit({ ip, slug, kind }) {
  const windowMs = kind === 'claim' ? 10 * 60 * 1000 : 60 * 1000;
  const max = kind === 'claim' ? 8 : 40;
  const windowId = Math.floor(Date.now() / windowMs);
  const id = `${kind}_${slug}_${ip}_${windowId}`.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 700);
  const ref = db().doc(`publicCallableRateLimits/${id}`);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = Number(snap.data()?.count || 0) + 1;
    if (count > max) {
      throw new HttpsError('resource-exhausted', 'Muitas tentativas. Aguarde e tente de novo.');
    }
    tx.set(ref, { count, kind, slug, updatedAt: new Date().toISOString() }, { merge: true });
  });
}
```

Do not persist raw IP in logs. Document id may contain IP; that collection is Function-only. Add Firestore rule later only if the collection would otherwise fall through default deny — root `firestore.rules` already ends with default deny, so no client rule is required.

Replace local `phoneDigits` / `phonesMatch` in `online-orders.js` with the domain imports (`domainPhoneDigits as phoneDigits` or update call sites). Keep behavior identical for existing WhatsApp/customer lookup.

- [ ] **Step 3: Rewrite `loadPublicTableStatus`**

Signature:

```js
async function loadPublicTableStatus(
  enterpriseId,
  enterprise,
  rawTableCodeInput,
  rawCustomerPhone,
  rawClaimToken
)
```

After resolving the table, load open sessions for `tableId` (same query as today). Map docs to `{ id, tableId, status, customerName, customerPhone, claimTokenHash, orderIds }`.

```js
const tokenHash = rawClaimToken ? hashClaimToken(String(rawClaimToken)) : '';
const matched = matchPublicTableSession(sessionRows, {
  customerPhone: rawCustomerPhone,
  claimTokenHash: tokenHash,
});

if (!matched) {
  const claimableSessions = isCompleteTablePhone(rawCustomerPhone)
    ? listClaimableSessions(sessionRows)
    : undefined;
  return { table: tableInfo, session: null, orders: [], ...(claimableSessions ? { claimableSessions } : {}) };
}

let claimToken;
if (!matched.claimTokenHash) {
  claimToken = mintClaimToken();
  await db()
    .doc(`enterprises/${enterpriseId}/tableSessions/${matched.id}`)
    .update({
      claimTokenHash: hashClaimToken(claimToken),
      claimedAt: new Date().toISOString(),
      claimedBy: matched.customerPhone ? 'waiter' : 'customer',
      updatedAt: new Date().toISOString(),
    });
}

// load orders by tableSessionId === matched.id (same mapping as today)
return {
  table: tableInfo,
  session: { /* same fields as today; subtotal/total = order sum, no fee */ },
  orders,
  ...(claimToken ? { claimToken } : {}),
};
```

If `rawCustomerPhone` is incomplete AND no token: return empty session/orders, no `claimableSessions`.

- [ ] **Step 4: Implement `claimTableSession`**

```js
async function handleClaimTableSession(enterpriseId, enterprise, data) {
  const rawTableCode = normalizeStoreSlug(data?.tableCode || '');
  const sessionId = String(data?.sessionId || '').trim();
  const customerName = String(data?.customerName || '').trim();
  const customerPhone = phoneDigits(data?.customerPhone);
  if (!rawTableCode || !sessionId) {
    throw new HttpsError('invalid-argument', 'tableCode and sessionId required');
  }
  // resolve table the same way as loadPublicTableStatus
  const sessRef = db().doc(`enterprises/${enterpriseId}/tableSessions/${sessionId}`);
  const claimToken = mintClaimToken();
  const claimTokenHash = hashClaimToken(claimToken);

  await db().runTransaction(async (tx) => {
    const openSnap = await tx.get(
      db().collection(`enterprises/${enterpriseId}/tableSessions`).where('tableId', '==', tableId)
    );
    const openSessions = openSnap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    const session = openSessions.find((s) => s.id === sessionId) || null;
    const verdict = evaluateClaimAttempt({
      session,
      tableId,
      customerName,
      customerPhone,
      openSessions,
    });
    if (!verdict.ok) {
      if (verdict.code === 'phone-owns-other') {
        return;
      }
      throw new HttpsError(verdict.code, 'Não foi possível reivindicar a comanda.');
    }
    tx.update(sessRef, {
      customerPhone,
      customerName: String(session.customerName || '').trim() || customerName,
      claimTokenHash,
      claimedAt: new Date().toISOString(),
      claimedBy: 'customer',
      updatedAt: new Date().toISOString(),
    });
  });

  const owned = await loadPublicTableStatus(
    enterpriseId,
    enterprise,
    rawTableCode,
    customerPhone,
    null
  );
  if (!owned.session) {
    throw new HttpsError('already-exists', 'Esta comanda já foi reivindicada.');
  }
  return { tableStatus: owned, claimToken: owned.claimToken || claimToken };
}
```

If `phone-owns-other`, skip the throw inside the transaction and after it call `loadPublicTableStatus` with that phone; return that status (spec: do not claim the second session).

- [ ] **Step 5: Change `placeOnlineOrderInternal` table branch**

Replace the name fallback:

```js
if (tableContext) {
  if (!isCompleteTablePhone(customerPhone)) {
    throw new HttpsError('invalid-argument', 'Informe um telefone válido com DDD');
  }
  const matchedSession = matchTableSessionForQrOrder(openSessions, customerPhone);
  // rest of create/update session unchanged, but persist phoneDigits(customerPhone)
  // set claimedBy: 'customer' on create
}
```

After the order write, if `tableSessionId` and the session has no `claimTokenHash`, mint token, save hash, include `claimToken` in `return { orderId, code, claimToken }`. Pickup/delivery returns stay `{ orderId, code }`.

Current Function allows table order without phone (`deliveryType !== 'table' && !customerPhone`). This step closes that hole.

- [ ] **Step 6: Route actions in `exports.getPublicOrderStatus`**

```js
exports.getPublicOrderStatus = onCall(async (request) => {
  const { enterpriseId, enterprise } = await resolveEnterpriseBySlug(request.data?.slug);
  const slug = normalizeStoreSlug(request.data?.slug);
  const ip = callerIp(request);

  if (request.data?.action === 'requestTableAttention') {
    return handleRequestTableAttention(enterpriseId, request.data);
  }

  if (request.data?.action === 'claimTableSession') {
    await assertPublicTableRateLimit({ ip, slug, kind: 'claim' });
    return handleClaimTableSession(enterpriseId, enterprise, request.data);
  }

  if (request.data?.tableCode) {
    await assertPublicTableRateLimit({ ip, slug, kind: 'status' });
    const tableStatus = await loadPublicTableStatus(
      enterpriseId,
      enterprise,
      request.data.tableCode,
      request.data.customerPhone,
      request.data.claimToken
    );
    return { tableStatus };
  }
  // existing orderId path unchanged
});
```

- [ ] **Step 7: Re-run domain tests**

Run: `node --test functions/online-orders-domain.test.cjs`

Expected: PASS

- [ ] **Step 8: Commit**

Skip unless the user asks.

Deploy note for later smoke: `firebase deploy --only functions:getPublicOrderStatus,functions:placeOnlineOrder --project checkout-shop-b5bb3`. Do not deploy unless the user asks.

---

### Task 3: Tipos e API web

**Files:**
- Modify: `packages/erp-core/src/tables.ts`
- Modify: `src/api/firestore/online-orders.ts`
- Modify: `src/api/firestore/tables.ts`
- Modify: `app/src/api/tables.ts` (map `claimedAt` / `claimedBy` if the mapper copies session fields)

**Interfaces:**
- Consumes: Function payloads from Task 2
- Produces:
  - `TableSession.claimedAt?: string`
  - `TableSession.claimedBy?: 'customer' | 'waiter'`
  - `PublicTableClaimableSession = { id: string; customerName: string; orderCount: number }`
  - `getPublicTableSessionStatusCf(slug, tableCode, customerPhone?, claimToken?): Promise<PublicTableSessionStatus>`
  - `claimTableSessionCf(input): Promise<{ tableStatus: PublicTableSessionStatus; claimToken: string }>`
  - `placeOnlineOrderCf` return includes `claimToken?: string`
  - `openNewTableSession` / `submitWaiterTableOrder` throw if phone incomplete

- [ ] **Step 1: Extend `TableSession`**

In `packages/erp-core/src/tables.ts`:

```ts
  claimedAt?: string;
  claimedBy?: 'customer' | 'waiter';
```

Do not add `claimTokenHash`.

- [ ] **Step 2: Extend public API types and callers**

```ts
export type PublicTableClaimableSession = {
  id: string;
  customerName: string;
  orderCount: number;
};

export type PublicTableSessionStatus = {
  table: { /* existing */ };
  session: { /* existing */ } | null;
  orders: PublicTableSessionOrder[];
  claimableSessions?: PublicTableClaimableSession[];
  claimToken?: string;
};

export async function getPublicTableSessionStatusCf(
  slug: string,
  tableCode: string,
  customerPhone?: string,
  claimToken?: string
): Promise<PublicTableSessionStatus> {
  const res = await call<
    { slug: string; tableCode: string; customerPhone?: string; claimToken?: string },
    { tableStatus: PublicTableSessionStatus }
  >('getPublicOrderStatus', { slug, tableCode, customerPhone, claimToken });
  return res.tableStatus;
}

export async function claimTableSessionCf(input: {
  slug: string;
  tableCode: string;
  sessionId: string;
  customerName: string;
  customerPhone: string;
}): Promise<{ tableStatus: PublicTableSessionStatus; claimToken: string }> {
  return call('getPublicOrderStatus', { action: 'claimTableSession', ...input });
}
```

Update `placeOnlineOrderCf` Promise type to `{ orderId: string; code: string; claimToken?: string }`.

- [ ] **Step 3: Recuse telefone incompleto nas APIs de mesa**

In both `src/api/firestore/tables.ts` and `app/src/api/tables.ts`, at the start of `openNewTableSession`:

```ts
  const phoneDigits = String(customerPhone || '').replace(/\D/g, '');
  if (phoneDigits.length !== 10 && phoneDigits.length !== 11) {
    throw new Error('Informe o telefone/WhatsApp com DDD.');
  }
```

Persist `customerPhone: phoneDigits` (digits), `claimedBy: 'waiter'`.

In `submitWaiterTableOrder`, after resolving `linkedCustomerPhone`:

```ts
  const linkedDigits = String(linkedCustomerPhone || '').replace(/\D/g, '');
  if (linkedDigits.length !== 10 && linkedDigits.length !== 11) {
    throw new Error('Informe o telefone/WhatsApp da comanda com DDD.');
  }
```

If `activeSession` had no phone and `customerPhone` was passed complete, write digits onto the session in the same batch.

- [ ] **Step 4: Typecheck web**

Run: `./node_modules/.bin/tsc --noEmit`

Expected: errors only in UI files not yet updated (storefront still calls the 3-arg status function — that remains valid because extra args are optional). If `tsc` fails on API files, fix them here.

- [ ] **Step 5: Commit**

Skip unless the user asks.

---

### Task 4: Vitrine pública — diálogo, storage, Parcial

**Files:**
- Modify: `src/sections/public-store/public-store-validation.ts`
- Modify: `src/sections/public-store/__tests__/public-store-validation.test.ts`
- Create: `src/sections/public-store/public-table-claim-dialog.tsx`
- Modify: `src/sections/public-store/view/public-storefront-view.tsx`
- Modify: `src/sections/public-store/public-table-order-dialog.tsx` (only if `onConfirm` must pass through token; prefer parent persistence)
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Consumes: `getPublicTableSessionStatusCf`, `claimTableSessionCf`, `placeOnlineOrderCf`, `computeTableSessionTotals` from `@erp/core`, `formatPhoneBr`, `isCompletePhoneBr`
- Produces: storage key still `erp.publicTableRequester.${slug}.${tableCode}` with `{ firstName, phone, claimToken }`

- [ ] **Step 1: Failing schema test**

Add to `public-store-validation.ts`:

```ts
export const TableClaimSchema = zod.object({
  firstName: zod.string().trim().min(2, 'Informe seu primeiro nome (mínimo 2 letras).'),
  phone: zod
    .string()
    .trim()
    .refine((val) => isCompletePhoneBr(val), 'Informe um telefone/WhatsApp válido com DDD.'),
});
export type TableClaimFormValues = zod.infer<typeof TableClaimSchema>;
```

Add test in `public-store-validation.test.ts`:

```ts
  it('valida reivindicação da comanda (nome + telefone completo)', () => {
    expect(TableClaimSchema.safeParse({ firstName: 'J', phone: '1199' }).success).toBe(false);
    expect(
      TableClaimSchema.safeParse({ firstName: 'Joao', phone: '(91) 98888-7777' }).success
    ).toBe(true);
  });
```

- [ ] **Step 2: Run test to verify fail then pass**

Run: `yarn vitest run src/sections/public-store/__tests__/public-store-validation.test.ts`

Expected after implementation: PASS

- [ ] **Step 3: Create `public-table-claim-dialog.tsx`**

MUI `Dialog` + `Form` + `Field` or controlled `TextField` like `public-table-order-dialog.tsx`. Phone `onChange` uses `formatPhoneBr`. If `claimableSessions.length > 0`, list radio/buttons with `customerName` and `orderCount`. Confirm calls parent `onIdentify` then, if a session is selected, parent `onClaim(sessionId)`.

Props:

```ts
type Props = {
  open: boolean;
  tableNumber: string;
  initialName?: string;
  initialPhone?: string;
  claimableSessions: PublicTableClaimableSession[];
  submitting?: boolean;
  onClose: () => void;
  onIdentify: (data: { firstName: string; phone: string }) => Promise<void>;
  onClaim: (sessionId: string) => Promise<void>;
};
```

Copy via i18n keys under `publicStore.tableClaim.*`.

- [ ] **Step 4: Wire storefront**

In `public-storefront-view.tsx`:

1. Parse storage `{ firstName, phone, claimToken }`.
2. `loadTableStatus` calls `getPublicTableSessionStatusCf(slug, tableCode, phone, claimToken)`.
3. If response `claimToken`, persist it.
4. Conta badge: `tableStatus?.orders?.length` only when `tableStatus.session` is non-null.
5. Click Conta with no session: open claim dialog, not the tracker.
6. After identify: reload status; if `session` open tracker; if `claimableSessions` keep dialog open with the list.
7. After claim: persist token, close dialog, open tracker.
8. Parcial line:

```tsx
import { computeTableSessionTotals } from '@erp/core';

const parcialTotal = tableStatus?.session
  ? computeTableSessionTotals({
      orderTotals: [Number(tableStatus.session.total || tableStatus.session.subtotal || 0)],
      includeServiceFee: true,
    }).total
  : 0;

`Solicitante: ${name} · Parcial: ${fCurrency(parcialTotal)}`
```

9. `handleConfirmTableOrder`: persist `claimToken` from `placeOnlineOrderCf` result.
10. Poll 12 s unchanged, now sending token.
11. `resource-exhausted`: `toast.error` asking to wait; do not retry in a loop.
12. Poll failure: keep previous `tableStatus` (today the `catch` already swallows; keep last state).

- [ ] **Step 5: i18n keys (pt / en / es)**

Portuguese:

```json
"tableClaim": {
  "title": "Ver minha comanda",
  "subtitle": "Informe nome e telefone para acompanhar só os seus pedidos.",
  "pick": "Escolha a comanda aberta pelo garçom",
  "orders": "{{count}} pedido(s)",
  "submit": "Continuar",
  "claim": "Esta é a minha comanda",
  "alreadyClaimed": "Outra pessoa já ficou com essa comanda.",
  "rateLimited": "Muitas tentativas. Aguarde e tente de novo."
}
```

Mirror in `en` and `es`.

- [ ] **Step 6: Lint and typecheck touched web files**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/public-store/public-store-validation.ts src/sections/public-store/public-table-claim-dialog.tsx src/sections/public-store/view/public-storefront-view.tsx src/api/firestore/online-orders.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/public-store/public-store-validation.ts src/sections/public-store/public-table-claim-dialog.tsx src/sections/public-store/view/public-storefront-view.tsx src/api/firestore/online-orders.ts
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings.

- [ ] **Step 7: Commit**

Skip unless the user asks.

---

### Task 5: App do garçom — máscara e telefone obrigatório

**Files:**
- Create: `app/src/lib/phone-br.ts`
- Create: `app/src/lib/phone-br.test.ts`
- Modify: `app/src/app/open-comanda.tsx`
- Modify: `app/src/app/table-menu.tsx`
- Modify: `app/src/app/(app)/table/[tableId].tsx`
- Modify: `app/src/api/tables.ts` (done in Task 3 if already patched; otherwise here)
- Modify: `app/src/locales/pt.json`, `en.json`, `es.json`

**Interfaces:**
- Consumes: Task 3 `openNewTableSession` / `submitWaiterTableOrder` throws
- Produces: `digitsOnly`, `formatPhoneBr`, `isCompletePhoneBr` in `app/src/lib/phone-br.ts` with the same output as `src/utils/br-docs.ts`

- [ ] **Step 1: Write failing mask tests**

```ts
import { describe, expect, it } from 'vitest';

import { formatPhoneBr, isCompletePhoneBr } from './phone-br';

describe('phone-br', () => {
  it('masks like the CRM', () => {
    expect(formatPhoneBr('91988887777')).toBe('(91) 98888-7777');
    expect(formatPhoneBr('9188887777')).toBe('(91) 8888-7777');
    expect(isCompletePhoneBr('(91) 98888-7777')).toBe(true);
    expect(isCompletePhoneBr('1199')).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run app/src/lib/phone-br.test.ts`

Expected: FAIL, module not found.

- [ ] **Step 3: Implement `app/src/lib/phone-br.ts`**

Copy `digitsOnly`, `formatPhoneBr`, `isCompletePhoneBr` from `src/utils/br-docs.ts`. No React Native imports.

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run app/src/lib/phone-br.test.ts`

Expected: PASS

- [ ] **Step 5: UI**

`open-comanda.tsx`: `onChangeText={(v) => setComandaPhone(formatPhoneBr(v))}`; confirm disabled unless name and `isCompletePhoneBr(comandaPhone)`; pass digits or masked string — API strips digits.

`table-menu.tsx`: if `!isCompletePhoneBr(menuSession.customerPhone)`, `Alert.alert` with `t('tables.error.phoneRequired')` and do not call `submitWaiterTableOrder`. Session antiga: navigate or inline field is out of scope if the alert is enough for this slice; spec says UI asks for the number. Add a small required phone field on `table-menu` when session phone is incomplete, then pass `customerPhone` into `submitWaiterTableOrder`.

`table/[tableId].tsx`: show `formatPhoneBr(session.customerPhone)`.

i18n:

- `tables.error.phoneRequired`: `Informe o telefone/WhatsApp com DDD.`
- `tables.customerPhone`: keep existing label; placeholder `(91) 98888-7777`

- [ ] **Step 6: App lint/typecheck + vitest**

```bash
yarn vitest run app/src/lib/phone-br.test.ts
cd app && npx eslint --max-warnings=0 src/lib/phone-br.ts src/app/open-comanda.tsx src/app/table-menu.tsx "src/app/(app)/table/[tableId].tsx" src/api/tables.ts && npx tsc --noEmit
```

Expected: PASS / 0 warnings.

- [ ] **Step 7: Commit**

Skip unless the user asks.

---

### Task 6: CRM mesas — telefone obrigatório

**Files:**
- Modify: `src/sections/pos/tables/table-session-drawer.tsx`
- Modify: `src/sections/pos/tables/view/tables-management-view.tsx`
- Modify: `src/api/firestore/tables.ts` (if Task 3 not done)

**Interfaces:**
- Consumes: `isCompletePhoneBr`, `formatPhoneBr`, Task 3 API throws
- Produces: criar comanda disabled without complete phone; lançar pedido asks phone when session has none

- [ ] **Step 1: Drawer create form**

Change label from `Telefone (opcional)` to `Telefone / WhatsApp`. Disable **Criar Comanda** unless `newComandaName.trim()` and `isCompletePhoneBr(newComandaPhone)`. Keep `formatPhoneBr` on change.

- [ ] **Step 2: Submit order on old session**

In `handleSubmitWaiterOrder`, if `selectedSession` exists and `!isCompletePhoneBr(selectedSession.customerPhone)`, toast `Informe o telefone/WhatsApp da comanda com DDD.` and return. Add a phone field on the drawer when the active session has no complete phone; lift state to `tables-management-view` and pass digits into `submitWaiterTableOrder(..., { customerPhone })`.

`onCreateSession` type becomes `(customerName: string, customerPhone: string) => Promise<void>`.

- [ ] **Step 3: Lint/typecheck**

```bash
./node_modules/.bin/eslint --fix src/sections/pos/tables/table-session-drawer.tsx src/sections/pos/tables/view/tables-management-view.tsx src/api/firestore/tables.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/tables/table-session-drawer.tsx src/sections/pos/tables/view/tables-management-view.tsx src/api/firestore/tables.ts
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings.

- [ ] **Step 4: Commit**

Skip unless the user asks.

---

### Task 7: Verificação final

**Files:**
- None new. Re-run gates.

**Interfaces:**
- Consumes: Tasks 1–6
- Produces: evidence list for the user

- [ ] **Step 1: Domain + unit tests**

```bash
node --test functions/online-orders-domain.test.cjs
yarn vitest run src/sections/public-store/__tests__/public-store-validation.test.ts app/src/lib/phone-br.test.ts
```

Expected: all PASS

- [ ] **Step 2: Full typecheck web + app lint**

```bash
./node_modules/.bin/tsc --noEmit
cd app && npx tsc --noEmit && npx eslint --max-warnings=0
```

- [ ] **Step 3: Browser smoke (local or production)**

Only if `yarn dev` is up or production already has the new Function. Otherwise mark `not-run`.

Checklist:

1. Open `/p/super-acai/mesa/mesa-01/` with empty storage: Conta without count; Parcial hidden.
2. Identify with phone that does not match: claim list if unclaimed sessions exist.
3. After waiter order + identify/claim: Conta lists orders and status; Parcial shows total with 10%.
4. Second browser without phone/token: still empty Conta.
5. mesa-02 QR customer with saved phone still sees own orders.

- [ ] **Step 4: Report residual**

List Function deploy as pending unless the user asked to deploy. Do not claim production mesa-01 fixed until Function deploy + smoke.

---

## Spec coverage

| Spec | Task |
|------|------|
| Match phone or token; empty otherwise | 1, 2 |
| claimableSessions + claim transaction | 1, 2, 4 |
| QR join by phone only | 1, 2 |
| Waiter phone required app+CRM | 3, 5, 6 |
| Mask | 4, 5, 6 |
| Parcial + 10% | 1, 4 |
| Rate limit | 2 |
| i18n | 4, 5 |
| Errors table | 2, 4 |
| Tests §9 | 1, 4, 5, 7 |
| No public Firestore read | 2 (unchanged rules) |
| Non-goals push/OTP/PDV | Global Constraints |
