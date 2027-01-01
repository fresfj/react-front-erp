# Fechamento parcial da comanda Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O garçom cobra a comanda com as 4 opções do cardápio público; cada parcela gera venda no caixa; a sessão fica aberta até o restante zerar; o CRM fecha só o que falta; preço, taxa e restante são recusados na Cloud Function.

**Architecture:** Helpers puros em `@erp/core` calculam parte, taxa e alocação. `settleTableSessionPayment` é a única escritora de venda `channel: 'table'` e de fechamento de sessão. App e CRM chamam a Function. Rules bloqueiam create de sale de mesa e fechamento pelo client.

**Tech Stack:** Expo SDK 58, React Native, Vite/MUI CRM, `@erp/core`, Firebase Auth/Firestore/Functions v2, Vitest, `node --test`.

## Global Constraints

- Spec: `docs/superpowers/specs/2027-01-01-waiter-table-partial-close-design.md`
- Callable: `settleTableSessionPayment` em `functions/table-settlement.js`, exportado por `functions/index.js`. Fora de `erpActions`
- App e CRM só enviam escolha: `splitMode`, `paymentMethod`, `includeServiceFee`, `itemKeys` / `peopleCount` / `customAmount`
- Tenant: `enterpriseId` da claim. `platformAdmin` pode liquidar o `enterpriseId` do pedido; membro de tenant só o próprio
- Permissão: Function lê `members/{uid}` e exige `tables` ou `pos` via a mesma regra de `getEffectivePermissions`
- Caixa aberto obrigatório
- Chave de item: `orderId:index`. Linha inteira
- Pessoas: 2–20; partes em centavos; resto na última parte não paga; `peopleSplitCount` trava após o primeiro pagamento `people`
- Um valor: o digitado entra no caixa; `> 0` e `<=` restante com o toggle
- Taxa 10% proporcional em `full` / `items` / `people` com toggle ligado
- Restante na tela: `computeTableSessionTotals` sobre `remainingSubtotal`
- i18n app: `app/src/locales/{pt,en,es}.json`. CRM: `src/locales/langs/{pt,en,es}/common.json`. Padrão `pt`
- Tokens app: `@erp/design-tokens`. Toque 44. Sem hex novo
- Nativo: sem `app.json`, `ios/`, `android/`, sem `prebuild --clean`
- App lint: `cd app && npx eslint --max-warnings=0` + `npx tsc --noEmit`
- CRM lint: `./node_modules/.bin/eslint --fix` + `--max-warnings=0` nos `.ts`/`.tsx` + `./node_modules/.bin/tsc --noEmit`
- Testes core: `yarn vitest run packages/erp-core/src/table-settlement.test.ts`
- Testes Function: `node --test functions/__tests__/table-settlement.test.js`
- Commit só quando o usuário pedir
- Deploy Function/rules só quando o usuário pedir
- Smoke nativo sem Simulator = `not-run`. Proibido PASS falso
- Não reverter a fatia de identificação de mesa no working tree
- Fora desta fatia: AppModal, Pedido enviado, glass, push, 4 opções no CRM, pagamento público que fecha mesa

## File map

| File | Responsibility |
|------|----------------|
| `packages/erp-core/src/table-settlement.ts` | Conta pura de parcela, pessoas, custom, chave de item |
| `packages/erp-core/src/table-settlement.test.ts` | Casos 10/3, custom, taxa, item já pago |
| `packages/erp-core/src/tables.ts` | Campos novos em `TableSession` |
| `packages/erp-core/src/index.ts` | Reexport dos helpers |
| `functions/table-settlement.js` | Callable, perm, caixa, transação, rate limit |
| `functions/__tests__/table-settlement.test.js` | Handler com memory db |
| `functions/index.js` | `exports.settleTableSessionPayment` |
| `firestore.rules` | Bloqueio de sale de mesa e fechamento client |
| `app/src/api/tables.ts` | Map dos campos; bump de restante; wrapper `closeTableSession`; `settleTableSessionPayment` |
| `src/api/firestore/tables.ts` | Mesmo no CRM |
| `app/src/app/pre-bill.tsx` | 4 opções e restante |
| `app/src/locales/{pt,en,es}.json` | Copy do app |
| `src/sections/pos/tables/table-session-drawer.tsx` | Já pago / falta pagar; fecha restante |
| `src/locales/langs/{pt,en,es}/common.json` | Copy CRM |

---

### Task 1: Helpers de liquidação em erp-core

**Files:**
- Create: `packages/erp-core/src/table-settlement.ts`
- Create: `packages/erp-core/src/table-settlement.test.ts`
- Modify: `packages/erp-core/src/tables.ts`
- Modify: `packages/erp-core/src/index.ts`

**Interfaces:**
- Consumes: `roundMoney`, `computeTableSessionTotals` from `packages/erp-core/src/money.ts`
- Produces:
  - `TableSplitMode = 'full' | 'items' | 'people' | 'custom'`
  - `tableItemKey(orderId: string, index: number): string`
  - `nextPeopleShare(remainingSubtotal: number, unpaidShares: number): number`
  - `allocateCustomPayment(input: { customAmount: number; remainingSubtotal: number; includeServiceFee: boolean }): { sliceSubtotal: number; serviceFeeAmount: number; chargeAmount: number } | null`
  - `computeSliceCharge(input: { mode: TableSplitMode; remainingSubtotal: number; includeServiceFee: boolean; selectedItemSubtotal?: number; unpaidPeopleShares?: number; customAmount?: number }): { sliceSubtotal: number; serviceFeeAmount: number; chargeAmount: number } | null`
  - `sessionRemainingCharge(remainingSubtotal: number, includeServiceFee: boolean): number`
  - `TableSession` ganha `amountPaid?`, `remainingSubtotal?`, `paidItemKeys?`, `saleIds?`, `peopleSplitCount?`, `peopleSharesPaid?`

- [ ] **Step 1: Write the failing tests**

Create `packages/erp-core/src/table-settlement.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
  allocateCustomPayment,
  computeSliceCharge,
  nextPeopleShare,
  sessionRemainingCharge,
  tableItemKey,
} from './table-settlement';

describe('tableItemKey', () => {
  it('joins order id and index', () => {
    expect(tableItemKey('ord-1', 2)).toBe('ord-1:2');
  });
});

describe('nextPeopleShare', () => {
  it('splits 10.00 into 3.33 then 3.33 then 3.34', () => {
    const first = nextPeopleShare(10, 3);
    const second = nextPeopleShare(10 - first, 2);
    const third = nextPeopleShare(10 - first - second, 1);
    expect(first).toBe(3.33);
    expect(second).toBe(3.33);
    expect(third).toBe(3.34);
  });
});

describe('allocateCustomPayment', () => {
  it('keeps typed amount as charge without fee', () => {
    expect(
      allocateCustomPayment({ customAmount: 4, remainingSubtotal: 10, includeServiceFee: false })
    ).toEqual({ sliceSubtotal: 4, serviceFeeAmount: 0, chargeAmount: 4 });
  });

  it('splits typed amount into subtotal and fee when toggle is on', () => {
    expect(
      allocateCustomPayment({ customAmount: 5.5, remainingSubtotal: 10, includeServiceFee: true })
    ).toEqual({ sliceSubtotal: 5, serviceFeeAmount: 0.5, chargeAmount: 5.5 });
  });

  it('rejects amount above remaining charge', () => {
    expect(
      allocateCustomPayment({ customAmount: 12, remainingSubtotal: 10, includeServiceFee: true })
    ).toBeNull();
  });
});

describe('computeSliceCharge', () => {
  it('charges remaining plus 10 percent on full', () => {
    expect(
      computeSliceCharge({ mode: 'full', remainingSubtotal: 10, includeServiceFee: true })
    ).toEqual({ sliceSubtotal: 10, serviceFeeAmount: 1, chargeAmount: 11 });
  });

  it('rejects items subtotal above remaining', () => {
    expect(
      computeSliceCharge({
        mode: 'items',
        remainingSubtotal: 5,
        includeServiceFee: false,
        selectedItemSubtotal: 8,
      })
    ).toBeNull();
  });
});

describe('sessionRemainingCharge', () => {
  it('adds fee on remaining subtotal', () => {
    expect(sessionRemainingCharge(10, true)).toBe(11);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `yarn vitest run packages/erp-core/src/table-settlement.test.ts`

Expected: FAIL, cannot find `./table-settlement`

- [ ] **Step 3: Write the helpers and types**

Create `packages/erp-core/src/table-settlement.ts`:

```ts
import { computeTableSessionTotals, roundMoney } from './money';

export type TableSplitMode = 'full' | 'items' | 'people' | 'custom';

export type SliceCharge = {
  sliceSubtotal: number;
  serviceFeeAmount: number;
  chargeAmount: number;
};

export function tableItemKey(orderId: string, index: number): string {
  return `${orderId}:${index}`;
}

export function nextPeopleShare(remainingSubtotal: number, unpaidShares: number): number {
  const shares = Math.max(1, Math.floor(unpaidShares));
  const cents = Math.round(roundMoney(remainingSubtotal) * 100);
  if (shares === 1) return roundMoney(cents / 100);
  return roundMoney(Math.floor(cents / shares) / 100);
}

export function sessionRemainingCharge(
  remainingSubtotal: number,
  includeServiceFee: boolean
): number {
  return computeTableSessionTotals({
    orderTotals: [remainingSubtotal],
    includeServiceFee,
  }).total;
}

export function allocateCustomPayment(input: {
  customAmount: number;
  remainingSubtotal: number;
  includeServiceFee: boolean;
}): SliceCharge | null {
  const chargeAmount = roundMoney(input.customAmount);
  const maxCharge = sessionRemainingCharge(input.remainingSubtotal, input.includeServiceFee);
  if (!(chargeAmount > 0) || chargeAmount - maxCharge > 0.001) return null;
  if (!input.includeServiceFee) {
    if (chargeAmount - input.remainingSubtotal > 0.001) return null;
    return { sliceSubtotal: chargeAmount, serviceFeeAmount: 0, chargeAmount };
  }
  const sliceSubtotal = Math.min(input.remainingSubtotal, roundMoney(chargeAmount / 1.1));
  return {
    sliceSubtotal,
    serviceFeeAmount: roundMoney(chargeAmount - sliceSubtotal),
    chargeAmount,
  };
}

export function computeSliceCharge(input: {
  mode: TableSplitMode;
  remainingSubtotal: number;
  includeServiceFee: boolean;
  selectedItemSubtotal?: number;
  unpaidPeopleShares?: number;
  customAmount?: number;
}): SliceCharge | null {
  const remaining = roundMoney(input.remainingSubtotal);
  if (remaining <= 0) return null;

  if (input.mode === 'full') {
    const totals = computeTableSessionTotals({
      orderTotals: [remaining],
      includeServiceFee: input.includeServiceFee,
    });
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  if (input.mode === 'items') {
    const sliceSubtotal = roundMoney(input.selectedItemSubtotal || 0);
    if (sliceSubtotal <= 0 || sliceSubtotal - remaining > 0.001) return null;
    const totals = computeTableSessionTotals({
      orderTotals: [sliceSubtotal],
      includeServiceFee: input.includeServiceFee,
    });
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  if (input.mode === 'people') {
    const unpaid = Math.floor(input.unpaidPeopleShares || 0);
    if (unpaid < 1) return null;
    const sliceSubtotal = nextPeopleShare(remaining, unpaid);
    const totals = computeTableSessionTotals({
      orderTotals: [sliceSubtotal],
      includeServiceFee: input.includeServiceFee,
    });
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  return allocateCustomPayment({
    customAmount: Number(input.customAmount || 0),
    remainingSubtotal: remaining,
    includeServiceFee: input.includeServiceFee,
  });
}
```

Add to `TableSession` in `packages/erp-core/src/tables.ts` after `total: number;`:

```ts
  amountPaid?: number;
  remainingSubtotal?: number;
  paidItemKeys?: string[];
  saleIds?: string[];
  peopleSplitCount?: number;
  peopleSharesPaid?: number;
```

Add to `packages/erp-core/src/index.ts`:

```ts
export type { TableSplitMode, SliceCharge } from './table-settlement';
export {
  allocateCustomPayment,
  computeSliceCharge,
  nextPeopleShare,
  sessionRemainingCharge,
  tableItemKey,
} from './table-settlement';
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `yarn vitest run packages/erp-core/src/table-settlement.test.ts`

Expected: PASS, 8 tests

- [ ] **Step 5: Lint core consumers**

Run: `./node_modules/.bin/tsc --noEmit`

Expected: exit 0

Skip commit unless the user asks.

---

### Task 2: Cloud Function settleTableSessionPayment

**Files:**
- Create: `functions/table-settlement.js`
- Create: `functions/__tests__/table-settlement.test.js`
- Modify: `functions/index.js`

**Interfaces:**
- Consumes: money rules from Task 1, copied as JS with the same numbers
- Produces:
  - `createTableSettlementHandlers({ db, nowIso, enqueueNfce })`
  - `handlers.settleTableSessionPayment(request)`
  - Request data: `{ enterpriseId, sessionId, splitMode, paymentMethod, includeServiceFee, itemKeys?, peopleCount?, customAmount? }`
  - Response: `{ saleId, remainingSubtotal, remainingAmount, sessionClosed }`
  - `exports.settleTableSessionPayment` callable

- [ ] **Step 1: Write the failing handler tests**

Create `functions/__tests__/table-settlement.test.js` with a memory db that supports `doc`, `collection().where().get()`, `collection().doc()` auto-id, and `runTransaction` get/set/update. Seed:

- `enterprises/loja-1/members/wait-1` `{ role: 'operador', permissions: ['tables'] }`
- `enterprises/loja-1/cashSessions/cash-1` `{ status: 'open', openedAt: '2027-01-01T10:00:00.000Z' }`
- `enterprises/loja-1/tableSessions/sess-1` `{ tableId: 'tbl-1', tableNumber: '01', status: 'open', orderIds: ['ord-1'], subtotal: 10, total: 10 }`
- `enterprises/loja-1/onlineOrders/ord-1` `{ tableSessionId: 'sess-1', items: [{ productId: 'p1', productName: 'Açaí', productSku: 'A1', unit: 'un', qty: 1, unitPrice: 10, lineTotal: 10 }], total: 10 }`
- `enterprises/loja-1/tables/tbl-1` `{ number: '01', status: 'occupied', activeSessionId: 'sess-1' }`
- `enterprises/loja-1/products/p1` `{ unitCost: 4 }`

Auth helper: `{ uid: 'wait-1', token: { enterpriseId: 'loja-1', role: 'operador' } }`.

Tests required:

1. unauthenticated → `unauthenticated`
2. token `enterpriseId: 'loja-2'` → `permission-denied`
3. operador sem `tables` e sem `pos` → `permission-denied`
4. sem caixa `open` → `failed-precondition`
5. `splitMode: 'full'`, `includeServiceFee: true`, `paymentMethod: 'cash'` → sale total `11`, session `closed`, table `available`
6. `splitMode: 'custom'`, `customAmount: 4`, fee off → sale `4`, session still `open`, `remainingSubtotal` `6`
7. second custom `4` then remaining `2`; third custom `2` closes
8. `splitMode: 'items'`, `itemKeys: ['ord-1:0']` then same key again → `invalid-argument`
9. `customAmount: 99` → `invalid-argument`
10. two open sessions on same table: closing one leaves table `occupied`
11. 31st call in the same uid+IP window → `resource-exhausted`

Example assertion for test 5:

```js
const result = await handlers.settleTableSessionPayment(
  waiterRequest({
    enterpriseId: 'loja-1',
    sessionId: 'sess-1',
    splitMode: 'full',
    paymentMethod: 'cash',
    includeServiceFee: true,
  })
);
assert.equal(result.sessionClosed, true);
assert.equal(result.remainingSubtotal, 0);
assert.equal(db.docs.get('enterprises/loja-1/tableSessions/sess-1').status, 'closed');
assert.equal(db.docs.get('enterprises/loja-1/tables/tbl-1').status, 'available');
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test functions/__tests__/table-settlement.test.js`

Expected: FAIL, cannot find `../table-settlement`

- [ ] **Step 3: Implement the Function**

Create `functions/table-settlement.js` as CommonJS.

Money helpers in the same file, matching Task 1:

- `roundMoney(n)`
- `sessionRemainingCharge(remaining, fee)`
- `nextPeopleShare(remaining, unpaid)`
- `computeSliceCharge(...)`

`memberHasTablesOrPos(member, role)`:

- `admin` / `gestor` → true
- explicit `permissions` list → has `tables` or `pos`
- empty/missing list → default operador has `pos`, so true
- otherwise false

Handler flow:

1. Require `request.auth`. Else `unauthenticated`.
2. Rate limit uid + IP, 30 / 10 min, doc `tableSettlementRateLimits/{uid}_{ip}_{window}`. Over → `resource-exhausted` with `Muitas tentativas. Aguarde e tente de novo.`
3. `enterpriseId` / `sessionId` required.
4. If not `platformAdmin` and token `enterpriseId` differs → `permission-denied`.
5. Load member. Missing or inactive or no perm → `permission-denied`.
6. Find latest `cashSessions` with `status == 'open'`. None → `failed-precondition` `Abra o caixa antes de encerrar a comanda.`
7. Load session. Missing or not `open` → `failed-precondition`.
8. Load orders by `session.orderIds`. Build item map `orderId:index` → line.
9. `paidItemKeys` default `[]`. `peopleSharesPaid` default `0`.
10. `orderSubtotal` = sum of item `lineTotal`. `paidItemsSubtotal` = sum of paid keys. `maxRemaining` = `orderSubtotal - paidItemsSubtotal`. `remainingSubtotal` = number stored ? `min(stored, maxRemaining)` : `maxRemaining`.
11. Validate mode payload. `people`: `peopleCount` 2–20; if `session.peopleSplitCount` set, request must match. `items`: every key exists, not in `paidItemKeys`, belongs to session. `custom`: number.
12. `unpaidPeopleShares = (peopleSplitCount || peopleCount) - peopleSharesPaid`.
13. `computeSliceCharge`. Null → `invalid-argument`.
14. Transaction:
    - Re-read session; abort `aborted` if `updatedAt` changed or status not `open`.
    - Create sale with current close shape, `channel: 'table'`, `payments: [{ method, amount: chargeAmount }]`, `deliveryFee: serviceFeeAmount`.
    - `full` / `items`: sale items from charged lines, `unitCost` from `products/{id}` or `0`.
    - `people` / `custom`: one synthetic item, `productName` `Parcela mesa` or `Valor informado`.
    - Update session: `amountPaid += charge`, `remainingSubtotal -= sliceSubtotal`, append `saleIds`, `saleId`, `paidItemKeys` if items, people fields if people.
    - If new remaining `== 0`: orders `fulfillmentStatus: 'delivered'`, session `closed`, `total` = `amountPaid`, table available only if no other `open` session on that `tableId`.
15. Best-effort `enqueueNfce(enterpriseId, saleId)`. Catch and ignore.
16. Return `{ saleId, remainingSubtotal, remainingAmount, sessionClosed }`.

Payment methods allowed: `cash` | `pix` | `credit_card` | `debit_card`.

In `functions/index.js` after waiter QR exports:

```js
const tableSettlement = require('./table-settlement');
exports.settleTableSessionPayment = onCall(async (request) =>
  tableSettlement.handlers.settleTableSessionPayment(request)
);
```

Initialize handlers with `getFirestore()` at module load, same pattern as other modules that close over `db`. If `table-settlement.js` cannot call `getFirestore()` at load in tests, export `createTableSettlementHandlers` and lazy-init default handlers on first call.

- [ ] **Step 4: Run tests and syntax check**

Run: `node --test functions/__tests__/table-settlement.test.js && node --check functions/table-settlement.js && node --check functions/index.js`

Expected: all tests PASS, syntax OK

Skip commit unless the user asks.

---

### Task 3: Firestore rules

**Files:**
- Modify: `firestore.rules` (`sales` and `tableSessions` matches)

**Interfaces:**
- Consumes: field names from Task 1
- Produces: client cannot create `channel == 'table'` sale; client cannot close session or decrease settlement fields

- [ ] **Step 1: Tighten sales create/update**

Replace the `sales` match with:

```
    match /enterprises/{enterpriseId}/sales/{id} {
      allow read: if erpHasPerm(enterpriseId, 'pos') || erpHasPerm(enterpriseId, 'customers');
      allow create: if (erpHasPerm(enterpriseId, 'pos') || erpHasPerm(enterpriseId, 'tables'))
        && request.resource.data.channel != 'table';
      allow update, delete: if erpHasPerm(enterpriseId, 'pos')
        && resource.data.channel != 'table';
    }
```

- [ ] **Step 2: Tighten tableSessions writes**

Replace the `tableSessions` match with helpers inline:

```
    match /enterprises/{enterpriseId}/tableSessions/{id} {
      allow read: if erpHasPerm(enterpriseId, 'tables') || erpHasPerm(enterpriseId, 'pos');
      allow create: if erpHasPerm(enterpriseId, 'tables') || erpHasPerm(enterpriseId, 'pos');
      allow update: if (erpHasPerm(enterpriseId, 'tables') || erpHasPerm(enterpriseId, 'pos'))
        && request.resource.data.status == resource.data.status
        && request.resource.data.status != 'closed'
        && !request.resource.data.diff(resource.data).affectedKeys()
          .hasAny(['amountPaid', 'paidItemKeys', 'saleIds', 'peopleSplitCount', 'peopleSharesPaid', 'saleId', 'closedAt'])
        && (
          !('remainingSubtotal' in request.resource.data.diff(resource.data).affectedKeys())
          || (
            request.resource.data.orderIds.size() > resource.data.orderIds.size()
            && request.resource.data.remainingSubtotal >= resource.data.remainingSubtotal
          )
        );
      allow delete: if false;
    }
```

If a legacy session has no `remainingSubtotal`, the increase rule must still allow the first client write that sets `remainingSubtotal` only when `orderIds` grows. Add:

```
        && (
          !('remainingSubtotal' in request.resource.data.diff(resource.data).affectedKeys())
          || (
            request.resource.data.orderIds.size() > resource.data.orderIds.size()
            && (
              !('remainingSubtotal' in resource.data)
              || request.resource.data.remainingSubtotal >= resource.data.remainingSubtotal
            )
          )
        )
```

- [ ] **Step 3: Syntax-check rules file presence**

Confirm default deny at the end of `firestore.rules` is unchanged: `match /{document=**} { allow read, write: if false; }`.

Do not deploy.

Skip commit unless the user asks.

---

### Task 4: Clients, session map, remaining bump

**Files:**
- Modify: `app/src/api/tables.ts`
- Modify: `src/api/firestore/tables.ts`

**Interfaces:**
- Consumes: `settleTableSessionPayment` callable; `TableSession` fields from Task 1
- Produces:
  - `settleTableSessionPayment(enterpriseId, input): Promise<{ saleId: string; remainingSubtotal: number; remainingAmount: number; sessionClosed: boolean }>`
  - `closeTableSession(...)` calls the Function with `splitMode: 'full'`
  - `mapTableSession` reads the new fields
  - `submitWaiterTableOrder` increases `remainingSubtotal` by `orderSubtotal` when appending to an open session

- [ ] **Step 1: Map new session fields in both clients**

In both `mapTableSession` functions add:

```ts
    amountPaid: typeof data.amountPaid === 'number' ? data.amountPaid : undefined,
    remainingSubtotal:
      typeof data.remainingSubtotal === 'number' ? data.remainingSubtotal : undefined,
    paidItemKeys: Array.isArray(data.paidItemKeys) ? data.paidItemKeys.map(String) : undefined,
    saleIds: Array.isArray(data.saleIds) ? data.saleIds.map(String) : undefined,
    peopleSplitCount:
      typeof data.peopleSplitCount === 'number' ? data.peopleSplitCount : undefined,
    peopleSharesPaid:
      typeof data.peopleSharesPaid === 'number' ? data.peopleSharesPaid : undefined,
```

- [ ] **Step 2: Bump remaining when a new order is appended**

In both `submitWaiterTableOrder` session updates, after `nextSubtotal`:

```ts
        remainingSubtotal: roundMoney(
          (typeof activeSession.remainingSubtotal === 'number'
            ? activeSession.remainingSubtotal
            : activeSession.subtotal) + orderSubtotal
        ),
```

On new session create, set `remainingSubtotal: orderSubtotal` and `amountPaid: 0`.

- [ ] **Step 3: Add the callable and replace close writes**

App `app/src/api/tables.ts`:

```ts
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/lib/firebase';

export type SettleTableSessionPaymentInput = {
  sessionId: string;
  splitMode: 'full' | 'items' | 'people' | 'custom';
  paymentMethod: AppPayOnDeliveryMethod;
  includeServiceFee: boolean;
  itemKeys?: string[];
  peopleCount?: number;
  customAmount?: number;
};

export async function settleTableSessionPayment(
  enterpriseId: string,
  input: SettleTableSessionPaymentInput
): Promise<{
  saleId: string;
  remainingSubtotal: number;
  remainingAmount: number;
  sessionClosed: boolean;
}> {
  const fn = httpsCallable(functions, 'settleTableSessionPayment');
  const result = await fn({ enterpriseId, ...input });
  return result.data as {
    saleId: string;
    remainingSubtotal: number;
    remainingAmount: number;
    sessionClosed: boolean;
  };
}
```

Replace the body of `closeTableSession` in both clients with:

```ts
  const settled = await settleTableSessionPayment(enterpriseId, {
    sessionId: session.id,
    splitMode: 'full',
    paymentMethod,
    includeServiceFee,
  });
  return { saleId: settled.saleId };
```

Keep the existing `closeTableSession` params so the CRM drawer call site stays valid. Unused product/order args may remain in the signature.

CRM callable uses `FUNCTIONS` from `src/lib/firebase` and `httpsCallable`.

- [ ] **Step 4: Lint**

App:

```bash
cd app && npx eslint --fix src/api/tables.ts && npx eslint --max-warnings=0 src/api/tables.ts && npx tsc --noEmit
```

CRM:

```bash
./node_modules/.bin/eslint --fix src/api/firestore/tables.ts && ./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/tables.ts && ./node_modules/.bin/tsc --noEmit
```

Expected: 0 warnings, 0 errors

Skip commit unless the user asks.

---

### Task 5: Pré-conta do app com 4 opções

**Files:**
- Modify: `app/src/app/pre-bill.tsx`
- Modify: `app/src/locales/pt.json`
- Modify: `app/src/locales/en.json`
- Modify: `app/src/locales/es.json`
- Modify: `app/src/lib/table-menu.ts` only if a new error key is required

**Interfaces:**
- Consumes: `settleTableSessionPayment`, `computeSliceCharge`, `sessionRemainingCharge`, `tableItemKey`, session `paidItemKeys` / `remainingSubtotal` / `amountPaid` / `peopleSplitCount`
- Produces: waiter can register a partial payment or close when the slice zeros remaining

- [ ] **Step 1: Add i18n keys**

`pt.json`:

```json
  "tables.whatYouPay": "O que você vai pagar",
  "tables.split.full": "A conta toda",
  "tables.split.items": "Escolher itens",
  "tables.split.people": "Dividir por pessoa",
  "tables.split.custom": "Um valor",
  "tables.split.fullHint": "Fecha a comanda",
  "tables.split.itemsHint": "Marque o que entra nesta parcela",
  "tables.split.peopleHint": "O que falta em partes iguais",
  "tables.split.customHint": "Digite quanto entra agora",
  "tables.amountPaid": "Já pago",
  "tables.remaining": "Falta pagar",
  "tables.registerPayment": "Registrar pagamento",
  "tables.itemPaid": "Pago",
  "tables.peopleCount": "{count} pessoas",
  "tables.customAmount": "Quanto entra agora?",
  "tables.paymentRegistered": "Pagamento registrado",
  "tables.error.settle": "Não foi possível registrar o pagamento.",
  "tables.error.rateLimit": "Muitas tentativas. Aguarde e tente de novo."
```

`en.json`:

```json
  "tables.whatYouPay": "What you will pay",
  "tables.split.full": "The whole bill",
  "tables.split.items": "Choose items",
  "tables.split.people": "Split by person",
  "tables.split.custom": "An amount",
  "tables.split.fullHint": "Closes the tab",
  "tables.split.itemsHint": "Select what goes in this payment",
  "tables.split.peopleHint": "What's left in equal parts",
  "tables.split.customHint": "Type how much to take now",
  "tables.amountPaid": "Already paid",
  "tables.remaining": "Left to pay",
  "tables.registerPayment": "Register payment",
  "tables.itemPaid": "Paid",
  "tables.peopleCount": "{count} people",
  "tables.customAmount": "How much now?",
  "tables.paymentRegistered": "Payment registered",
  "tables.error.settle": "Could not register the payment.",
  "tables.error.rateLimit": "Too many attempts. Wait and try again."
```

`es.json`:

```json
  "tables.whatYouPay": "Lo que vas a pagar",
  "tables.split.full": "La cuenta toda",
  "tables.split.items": "Elegir ítems",
  "tables.split.people": "Dividir por persona",
  "tables.split.custom": "Un valor",
  "tables.split.fullHint": "Cierra la comanda",
  "tables.split.itemsHint": "Marca lo que entra en esta cuota",
  "tables.split.peopleHint": "Lo que falta en partes iguales",
  "tables.split.customHint": "Escribe cuánto entra ahora",
  "tables.amountPaid": "Ya pagado",
  "tables.remaining": "Falta pagar",
  "tables.registerPayment": "Registrar pago",
  "tables.itemPaid": "Pagado",
  "tables.peopleCount": "{count} personas",
  "tables.customAmount": "¿Cuánto entra ahora?",
  "tables.paymentRegistered": "Pago registrado",
  "tables.error.settle": "No se pudo registrar el pago.",
  "tables.error.rateLimit": "Demasiados intentos. Espera e inténtalo de nuevo."
```

If `t()` does not interpolate `{count}`, render `` `${peopleCount} ${t('tables.split.people')}` `` instead of a broken template.

- [ ] **Step 2: Drive remaining from session fields**

In `pre-bill.tsx`:

```ts
  const remainingSubtotal =
    typeof preBillSession?.remainingSubtotal === 'number'
      ? preBillSession.remainingSubtotal
      : pbSubtotal;
  const amountPaid = Number(preBillSession?.amountPaid || 0);
  const remainingCharge = sessionRemainingCharge(remainingSubtotal, includeServiceFee);
```

Show rows `tables.amountPaid` and `tables.remaining`.

- [ ] **Step 3: Render the four options**

State: `splitMode` default `'full'`, `selectedItemKeys: Record<string, boolean>`, `peopleCount` default `session.peopleSplitCount || 2`, `customAmountStr`.

Build flat items from `sessionOrders` with `tableItemKey(order.id, idx)`.

Paid keys: checkbox disabled, label `tables.itemPaid`.

People stepper: minus/plus 44×44; disable minus/plus when `peopleSplitCount` is already stored.

Custom: `TextInput` decimal, max `remainingCharge`.

CTA label: slice that zeros remaining → `tables.close`; otherwise `tables.registerPayment`.

`handleCloseSession` becomes `handleSettle`:

```ts
      const result = await settleTableSessionPayment(enterpriseId, {
        sessionId: preBillSession.id,
        splitMode,
        paymentMethod,
        includeServiceFee,
        itemKeys: splitMode === 'items' ? selectedKeys : undefined,
        peopleCount: splitMode === 'people' ? peopleCount : undefined,
        customAmount: splitMode === 'custom' ? parsedCustom : undefined,
      });
      if (!result.sessionClosed) {
        setCloseError('');
        return;
      }
```

On partial success stay on the sheet so the session listener refreshes remaining. On close, keep the current `router.replace` to the table.

Map `resource-exhausted` to `tables.error.rateLimit` without retry loop. Other failures: `mapWriteError` / `tables.error.settle`.

Tokens from `useTheme()`. No new hex.

- [ ] **Step 4: Lint app**

```bash
cd app && npx eslint --fix src/app/pre-bill.tsx src/api/tables.ts && npx eslint --max-warnings=0 src/app/pre-bill.tsx src/api/tables.ts && npx tsc --noEmit
```

Expected: 0 warnings, 0 errors

Skip commit unless the user asks.

---

### Task 6: CRM mostra restante e fecha só o que falta

**Files:**
- Modify: `src/sections/pos/tables/table-session-drawer.tsx`
- Modify: `src/sections/pos/tables/view/tables-management-view.tsx`
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Consumes: `closeTableSession` wrapper from Task 4; `sessionRemainingCharge`
- Produces: drawer shows paid/remaining; Fechar charges remaining only

- [ ] **Step 1: Add CRM i18n keys**

Under a new `tablesBill` object in each `common.json`:

pt:

```json
  "tablesBill": {
    "amountPaid": "Já pago",
    "remaining": "Falta pagar",
    "closeRemaining": "Fechar restante"
  }
```

en:

```json
  "tablesBill": {
    "amountPaid": "Already paid",
    "remaining": "Left to pay",
    "closeRemaining": "Close remaining"
  }
```

es:

```json
  "tablesBill": {
    "amountPaid": "Ya pagado",
    "remaining": "Falta pagar",
    "closeRemaining": "Cerrar restante"
  }
```

- [ ] **Step 2: Drawer totals use remaining**

In `table-session-drawer.tsx`:

```ts
  const remainingSubtotal =
    typeof activeSession?.remainingSubtotal === 'number'
      ? activeSession.remainingSubtotal
      : currentSessionSubtotal;
  const amountPaid = Number(activeSession?.amountPaid || 0);
  const serviceFeeAmount = includeServiceFee
    ? Math.round(remainingSubtotal * 0.1 * 100) / 100
    : 0;
  const finalCloseTotal = Math.round((remainingSubtotal + serviceFeeAmount) * 100) / 100;
```

Show `amountPaid` and remaining above the close box. Button label `tablesBill.closeRemaining` when `amountPaid > 0`.

`onCloseTable` stays the same; Task 4 already made `closeTableSession` charge remaining via `splitMode: 'full'`.

- [ ] **Step 3: Lint CRM**

```bash
./node_modules/.bin/eslint --fix src/sections/pos/tables/table-session-drawer.tsx src/sections/pos/tables/view/tables-management-view.tsx src/api/firestore/tables.ts && ./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/tables/table-session-drawer.tsx src/sections/pos/tables/view/tables-management-view.tsx src/api/firestore/tables.ts && ./node_modules/.bin/tsc --noEmit
```

Expected: 0 warnings, 0 errors

Skip commit unless the user asks.

---

### Task 7: Gates and smoke

**Files:**
- Modify: none unless a gate fails

**Interfaces:**
- Consumes: Tasks 1–6
- Produces: verification record for the ledger

- [ ] **Step 1: Automated gates**

```bash
yarn vitest run packages/erp-core/src/table-settlement.test.ts
node --test functions/__tests__/table-settlement.test.js
node --check functions/table-settlement.js
cd app && npx eslint --max-warnings=0 src/app/pre-bill.tsx src/api/tables.ts && npx tsc --noEmit
./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/tables.ts src/sections/pos/tables/table-session-drawer.tsx src/sections/pos/tables/view/tables-management-view.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: tests PASS; lint/tsc 0

- [ ] **Step 2: iOS smoke on iPhone 17 Pro Max**

Use the existing `npx expo run:ios --device "iPhone 17 Pro Max"` session. Function and rules must be deployed by the user before a live payment; if they are not deployed, mark payment items `not-run` and do not claim PASS.

1. Pré-conta shows the 4 options.
2. Partial custom payment keeps the table occupied and shows remaining.
3. Paid item cannot be selected again.
4. Last payment frees the table when no other session is open.
5. CRM close after a partial charges only remaining.
6. Android: `not-run` if no emulator.

- [ ] **Step 3: Scope check**

Confirm this plan did not modify:

- `app/src/app/(app)/alerts.tsx`
- `app/src/app/(app)/pos.tsx`
- `app/src/lib/push.ts`
- `app/app.json`
- public store payment request flow except remaining fields on the session document
- PDV `createSale`

Do not deploy unless the user asks:

```bash
firebase deploy --only functions:settleTableSessionPayment --project checkout-shop-b5bb3
firebase deploy --only firestore:rules --project checkout-shop-b5bb3
```
