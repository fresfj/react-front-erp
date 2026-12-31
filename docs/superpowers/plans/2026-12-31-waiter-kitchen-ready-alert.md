# Waiter Kitchen Ready Alert Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Avisar o garçom quando a cozinha marca Pronto e permitir Entregar no app mesmo se a cozinha não alterar o status.

**Architecture:** Domain libera `delivered` de salvaguarda. `updateOnlineOrderStatus` envia FCM na transição de mesa para `ready`. App escuta pedidos `ready`, mostra `AlertBanner` e pede confirmação ao Entregar fora de Pronto.

**Tech Stack:** Cloud Functions v2, FCM Admin, Expo SDK 58 `expo-notifications`, Firestore listeners, Vitest, `node --test`.

## Global Constraints

- Login Firebase. `enterpriseId` da claim/sessão do garçom. Sem `role: 'admin'` inventado.
- Sem pacote novo. Reusar `expo-notifications`, canal `table-alerts`, `AlertBanner`, `sendEachForMulticast`.
- Sem Function nova. Sem mudança em `firestore.rules`.
- Sem commit e sem deploy a menos que o usuário peça.
- i18n app `pt`/`en`/`es`. Copy FCM da Function em PT, como o chamado da mesa.
- App: tokens `@erp/design-tokens` e kit `app/src/components/ui/`. Toque 44.
- Qualidade `.ts`/`.tsx`: `eslint --fix`, `eslint --max-warnings=0`, `tsc --noEmit`. App: `expo lint` + `tsc --noEmit` em `app/`.
- Working tree em `main`. Não reverter fatias A/B/QR.

---

### Task 1: Domain guard de salvaguarda

**Files:**
- Modify: `functions/online-orders-domain.js`
- Test: `functions/online-orders-domain.test.cjs`

**Interfaces:**
- Consumes: `evaluateTableFulfillmentTransition(order, nextStatus)`
- Produces: mesa + `delivered` allow a partir de `accepted` \| `preparing` \| `ready` \| `out_for_delivery`

- [ ] **Step 1: Write the failing tests**

Replace the current deny case `table preparing to delivered is denied` and add:

```js
test('table preparing to delivered is allowed as waiter override', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'preparing' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table accepted to delivered is allowed as waiter override', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'accepted' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table out_for_delivery to delivered is allowed as waiter override', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'out_for_delivery' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});
```

Keep: ready→delivered allow, delivered idempotent, table destination out_for_delivery deny, delivery ready→delivered allow, preparing→ready allow.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test functions/online-orders-domain.test.cjs`
Expected: FAIL on preparing/accepted/out_for_delivery → delivered (`ok: false` vs `ok: true`)

- [ ] **Step 3: Write minimal implementation**

In `evaluateTableFulfillmentTransition`, replace the `next === 'delivered'` block with:

```js
  if (next === 'delivered') {
    if (current === 'delivered') return { ok: true, action: 'idempotent' };
    if (
      current === 'accepted' ||
      current === 'preparing' ||
      current === 'ready' ||
      current === 'out_for_delivery'
    ) {
      return { ok: true, action: 'update' };
    }
    return { ok: false, code: 'failed-precondition' };
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test functions/online-orders-domain.test.cjs`
Expected: PASS, 0 fail

---

### Task 2: Copy e Function do push Pronto

**Files:**
- Modify: `functions/table-alerts.js`
- Modify: `functions/online-orders.js`
- Test: `functions/__tests__/kitchen-ready-push.test.js`

**Interfaces:**
- Consumes: `collectEnterpriseStaffTokens`, `pruneInvalidTokens`, `updateOnlineOrderStatus`
- Produces: `formatKitchenReadyCopy(order)`, `sendKitchenReadyPush(enterpriseId, order)`, `shouldSendKitchenReadyPush(order, previousStatus, nextStatus)`

- [ ] **Step 1: Write the failing tests**

Create `functions/__tests__/kitchen-ready-push.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert/strict');

const { formatKitchenReadyCopy, shouldSendKitchenReadyPush } = require('../table-alerts');

test('kitchen ready copy uses table number and order code', () => {
  assert.deepEqual(formatKitchenReadyCopy({ tableNumber: '3', code: 'A12' }), {
    title: 'Mesa 3: pedido pronto',
    body: 'Pedido #A12 pronto para entregar',
  });
});

test('kitchen ready copy falls back without number or code', () => {
  assert.deepEqual(formatKitchenReadyCopy({}), {
    title: 'Mesa: pedido pronto',
    body: 'Pedido pronto para entregar',
  });
});

test('send kitchen ready only on table transition into ready', () => {
  assert.equal(
    shouldSendKitchenReadyPush(
      { deliveryType: 'table', fulfillmentStatus: 'preparing' },
      'preparing',
      'ready'
    ),
    true
  );
  assert.equal(
    shouldSendKitchenReadyPush(
      { deliveryType: 'table', fulfillmentStatus: 'ready' },
      'ready',
      'ready'
    ),
    false
  );
  assert.equal(
    shouldSendKitchenReadyPush(
      { deliveryType: 'pickup', fulfillmentStatus: 'preparing' },
      'preparing',
      'ready'
    ),
    false
  );
  assert.equal(
    shouldSendKitchenReadyPush(
      { deliveryType: 'table', fulfillmentStatus: 'ready' },
      'ready',
      'delivered'
    ),
    false
  );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test functions/__tests__/kitchen-ready-push.test.js`
Expected: FAIL, `formatKitchenReadyCopy` is not a function

- [ ] **Step 3: Implement helpers and wire the Function**

In `functions/table-alerts.js` add:

```js
function formatKitchenReadyCopy(order) {
  const mesa = tableLabel(order && order.tableNumber);
  const title = `${mesa}: pedido pronto`;
  const code = String((order && order.code) || '').trim();
  const body = code ? `Pedido #${code} pronto para entregar` : 'Pedido pronto para entregar';
  return { title, body };
}

function shouldSendKitchenReadyPush(order, previousStatus, nextStatus) {
  return (
    String((order && order.deliveryType) || '') === 'table' &&
    String(previousStatus || '') !== 'ready' &&
    String(nextStatus || '') === 'ready'
  );
}

async function sendKitchenReadyPush(enterpriseId, order) {
  if (!enterpriseId || !order || !order.id) return { sent: 0 };

  const waiterUid = order.waiterUid ? String(order.waiterUid) : '';
  const { tokens, owners } = await collectEnterpriseStaffTokens(enterpriseId, waiterUid);
  if (tokens.length === 0) return { sent: 0 };

  const copy = formatKitchenReadyCopy(order);
  const tableId = String(order.tableId || '');
  const url = tableId
    ? `/dashboard/pos/tables?tableId=${encodeURIComponent(tableId)}`
    : '/dashboard/pos/tables';
  const alertId = `ready:${String(order.id)}`;

  const result = await getMessaging().sendEachForMulticast({
    tokens,
    notification: { title: copy.title, body: copy.body },
    data: {
      title: copy.title,
      body: copy.body,
      alertId,
      orderId: String(order.id),
      tableId,
      tableNumber: String(order.tableNumber || ''),
      code: String(order.code || ''),
      type: 'kitchen_ready',
      url,
    },
    webpush: {
      fcmOptions: { link: url },
      notification: {
        title: copy.title,
        body: copy.body,
        icon: '/favicon/android-chrome-192x192.png',
        badge: '/favicon/android-chrome-192x192.png',
        vibrate: VIBRATE_PATTERN,
        requireInteraction: true,
        tag: alertId,
      },
    },
    android: {
      priority: 'high',
      notification: {
        sound: 'default',
        channelId: 'table-alerts',
        defaultVibrateTimings: false,
        vibrateTimingsMillis: VIBRATE_PATTERN,
      },
    },
    apns: {
      headers: { 'apns-priority': '10' },
      payload: {
        aps: {
          sound: 'default',
          alert: { title: copy.title, body: copy.body },
        },
      },
    },
  });

  await pruneInvalidTokens(enterpriseId, owners, result.responses);
  return { sent: result.successCount };
}
```

Export the three new functions from `module.exports`.

In `functions/online-orders.js`:

- Import `sendKitchenReadyPush` and `shouldSendKitchenReadyPush` from `./table-alerts`.
- Change the failed-precondition message to `'Table order cannot be delivered from this status'`.
- In the transaction return, include `previousFulfillment: String(orderData.fulfillmentStatus || '')`.
- After WhatsApp block, before `return`:

```js
  if (
    !txResult.skipNotify &&
    shouldSendKitchenReadyPush(txResult.orderData, txResult.previousFulfillment, fulfillmentStatus)
  ) {
    sendKitchenReadyPush(enterpriseId, { id: orderId, ...txResult.orderData }).catch((error) => {
      console.error('kitchen ready push failed', error);
    });
  }
```

- [ ] **Step 4: Run tests**

Run: `node --test functions/__tests__/kitchen-ready-push.test.js functions/online-orders-domain.test.cjs && node --check functions/online-orders.js && node --check functions/table-alerts.js`
Expected: PASS and check exit 0

---

### Task 3: Helpers do app, i18n e Entregar com confirmação

**Files:**
- Modify: `app/src/lib/table-order-status.ts`
- Modify: `app/src/lib/table-order-status.test.ts`
- Create: `app/src/lib/kitchen-ready-alert.ts`
- Create: `app/src/lib/kitchen-ready-alert.test.ts`
- Modify: `app/src/locales/pt.json`
- Modify: `app/src/locales/en.json`
- Modify: `app/src/locales/es.json`
- Modify: `app/src/app/(app)/table/[tableId].tsx`

**Interfaces:**
- Consumes: `TableSessionOrder.fulfillmentStatus`
- Produces: `canDeliverTableOrder`, `needsDeliverConfirm`, `kitchenReadyAlertId`, `collectNewKitchenReady`

- [ ] **Step 1: Write the failing tests**

Update `canDeliverTableOrder` test:

```ts
describe('canDeliverTableOrder', () => {
  it('allows kitchen and ready, refuses delivered', () => {
    expect(canDeliverTableOrder('ready')).toBe(true);
    expect(canDeliverTableOrder('preparing')).toBe(true);
    expect(canDeliverTableOrder('accepted')).toBe(true);
    expect(canDeliverTableOrder('out_for_delivery')).toBe(true);
    expect(canDeliverTableOrder('delivered')).toBe(false);
  });
});

describe('needsDeliverConfirm', () => {
  it('asks confirm unless the order is ready', () => {
    expect(needsDeliverConfirm('ready')).toBe(false);
    expect(needsDeliverConfirm('preparing')).toBe(true);
    expect(needsDeliverConfirm('accepted')).toBe(true);
    expect(needsDeliverConfirm('out_for_delivery')).toBe(true);
    expect(needsDeliverConfirm('delivered')).toBe(false);
  });
});
```

Create `app/src/lib/kitchen-ready-alert.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
  collectNewKitchenReady,
  kitchenReadyAlertId,
  shouldShowKitchenReadyBanner,
} from './kitchen-ready-alert';

describe('kitchenReadyAlertId', () => {
  it('prefixes the order id', () => {
    expect(kitchenReadyAlertId('ord-1')).toBe('ready:ord-1');
  });
});

describe('collectNewKitchenReady', () => {
  it('returns unseen ready orders', () => {
    const seen = new Set(['ready:a']);
    const rows = [
      { id: 'a', tableId: 't1', tableNumber: '1', code: 'A' },
      { id: 'b', tableId: 't2', tableNumber: '2', code: 'B' },
    ];
    expect(collectNewKitchenReady(seen, rows)).toEqual([
      { id: 'b', tableId: 't2', tableNumber: '2', code: 'B' },
    ]);
  });
});

describe('shouldShowKitchenReadyBanner', () => {
  it('hides the banner when that table is already open', () => {
    expect(shouldShowKitchenReadyBanner('t1', 't1')).toBe(false);
    expect(shouldShowKitchenReadyBanner('t1', 't2')).toBe(true);
    expect(shouldShowKitchenReadyBanner('t1', null)).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `yarn vitest run app/src/lib/table-order-status.test.ts app/src/lib/kitchen-ready-alert.test.ts`
Expected: FAIL (`preparing` still false; kitchen-ready module missing)

- [ ] **Step 3: Implement helpers, i18n, table screen**

`table-order-status.ts`:

```ts
export function canDeliverTableOrder(fulfillmentStatus: string): boolean {
  return (
    fulfillmentStatus === 'accepted' ||
    fulfillmentStatus === 'preparing' ||
    fulfillmentStatus === 'ready' ||
    fulfillmentStatus === 'out_for_delivery'
  );
}

export function needsDeliverConfirm(fulfillmentStatus: string): boolean {
  return canDeliverTableOrder(fulfillmentStatus) && fulfillmentStatus !== 'ready';
}
```

`kitchen-ready-alert.ts`:

```ts
export type KitchenReadyOrder = {
  id: string;
  tableId: string;
  tableNumber: string;
  code: string;
};

export function kitchenReadyAlertId(orderId: string): string {
  return `ready:${orderId}`;
}

export function collectNewKitchenReady(
  seen: Set<string>,
  rows: KitchenReadyOrder[]
): KitchenReadyOrder[] {
  return rows.filter((row) => row.id && !seen.has(kitchenReadyAlertId(row.id)));
}

export function shouldShowKitchenReadyBanner(
  orderTableId: string,
  viewedTableId: string | null
): boolean {
  return Boolean(orderTableId) && orderTableId !== viewedTableId;
}
```

Add the seven locale keys from the spec to `pt.json`, `en.json`, `es.json`.

On the table screen, import `needsDeliverConfirm`. Change Entregar press to:

```ts
onPress={() => {
  if (needsDeliverConfirm(order.fulfillmentStatus)) {
    Alert.alert(t('tables.order.deliverConfirmTitle'), t('tables.order.deliverConfirm'), [
      { text: t('tables.order.deliverCancel'), style: 'cancel' },
      {
        text: t('tables.order.deliver'),
        onPress: () => {
          void handleDeliver(session.id, order.id);
        },
      },
    ]);
    return;
  }
  void handleDeliver(session.id, order.id);
}}
```

- [ ] **Step 4: Run tests and app lint/typecheck**

Run:

```
yarn vitest run app/src/lib/table-order-status.test.ts app/src/lib/kitchen-ready-alert.test.ts
cd app && npx expo lint && npx tsc --noEmit
```

Expected: tests PASS; lint/tsc 0

---

### Task 4: Listener de prontos e banner no shell

**Files:**
- Modify: `app/src/api/orders.ts`
- Modify: `app/src/app/(app)/_layout.tsx`

**Interfaces:**
- Consumes: `subscribeReadyTableOrders`, `collectNewKitchenReady`, `shouldShowKitchenReadyBanner`, `kitchenReadyAlertId`
- Produces: banner de Pronto no shell autenticado

- [ ] **Step 1: Add listener**

In `orders.ts` add:

```ts
export type KitchenReadyOrder = {
  id: string;
  tableId: string;
  tableNumber: string;
  code: string;
};

export function subscribeReadyTableOrders(
  enterpriseId: string,
  cb: (rows: KitchenReadyOrder[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!enterpriseId) {
    cb([]);
    return () => undefined;
  }

  const col = enterpriseCollection(enterpriseId, 'onlineOrders');
  const q = query(col, where('fulfillmentStatus', '==', 'ready'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          if (String(data.status ?? '') !== 'accepted') return null;
          if (String(data.deliveryType ?? '') !== 'table') return null;
          const tableId = String(data.tableId ?? '');
          if (!tableId) return null;
          return {
            id: d.id,
            tableId,
            tableNumber: String(data.tableNumber ?? ''),
            code: String(data.code ?? d.id),
          };
        })
        .filter((row): row is KitchenReadyOrder => row != null);
      cb(rows);
    },
    (err) => {
      onError?.(err);
    }
  );
}
```

- [ ] **Step 2: Wire `(app)/_layout.tsx`**

- Import `subscribeReadyTableOrders` and the kitchen-ready helpers.
- Add `seenReadyIdsRef` and `firstReadySnapshotDoneRef`.
- Effect on `enterpriseId`: subscribe; first snapshot marks all current `ready:{id}` seen; later snapshots call `collectNewKitchenReady`; for the first new row that `shouldShowKitchenReadyBanner(row.tableId, viewedTableId)`, set banner with i18n title/body; mark every new id seen even if banner hidden.
- Prune seen ids that left the ready list.
- In the FCM foreground listener, if `String(data.type) === 'kitchen_ready'`, mark `alertId` or `kitchenReadyAlertId(orderId)` seen; skip banner when `shouldShowKitchenReadyBanner` is false; otherwise show existing banner from notification title/body.

Keep the 6 s table-call loop unchanged.

- [ ] **Step 3: Lint and typecheck app**

Run: `cd app && npx expo lint && npx tsc --noEmit`
Expected: 0 errors, 0 warnings on touched files. Also `./node_modules/.bin/eslint --fix` then `--max-warnings=0` on touched app `.ts`/`.tsx`.

---

### Task 5: Verification

**Files:** none new

- [ ] **Step 1: Automated**

```
node --test functions/online-orders-domain.test.cjs functions/__tests__/kitchen-ready-push.test.js
node --check functions/online-orders.js
node --check functions/table-alerts.js
yarn vitest run app/src/lib/table-order-status.test.ts app/src/lib/kitchen-ready-alert.test.ts
cd app && npx expo lint && npx tsc --noEmit
./node_modules/.bin/tsc --noEmit
```

Expected: all PASS / exit 0

- [ ] **Step 2: Honest smoke notes**

Record PASS / PARTIAL / not-run for:

1. Entregar on Na cozinha shows confirm and writes delivered (needs deployed Function)
2. Entregar on Pronto skips confirm
3. Kitchen ready banner via Firestore listener
4. Native push on physical device
5. Banner hidden while that table is open

Function deploy remains not-run unless the user asks.
