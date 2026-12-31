# Status do pedido e baixa de Pronto no app do Garçom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O app do garçom mostra a etapa de cada pedido na tela da mesa e só baixa Entregar quando o pedido está `ready`; a Function recusa pular de Na cozinha para Entregue em pedido de mesa.

**Architecture:** `evaluateTableFulfillmentTransition` em `functions/online-orders-domain.js` decide a guarda. `updateOnlineOrderStatus` aplica a guarda em transação. O app escuta `onlineOrders` por `tableSessionId` das comandas abertas e chama a mesma callable com `delivered`.

**Tech Stack:** Cloud Functions v2 (`onCall`), Firestore Admin SDK, Expo / React Native, Firebase JS SDK, `node --test`, Vitest na raiz.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-31-waiter-table-order-status-design.md`
- Superfície: card da comanda em `/table/[tableId]`
- Lista: pedidos `status === 'accepted'` cuja `tableSessionId` é comanda aberta desta mesa
- Entregar visível só se `fulfillmentStatus === 'ready'`
- Pedido de mesa: `delivered` só a partir de `ready`. Já `delivered` é idempotente. `out_for_delivery` recusado
- Retirada/delivery: avanço atual permanece
- Cozinha continua marcando `ready`
- Fechar comanda: lote client inalterado
- Rules `onlineOrders` inalteradas nesta fatia
- Caixa fechado não bloqueia Entregar. Menu e abrir comanda continuam bloqueados
- `enterpriseId` da sessão do garçom, não da rota
- i18n `pt`/`en`/`es` nas chaves da spec §8
- App: tokens CRM + kit `app/src/components/ui/`. Sem MUI. Toque 44. Espaço múltiplo de 8. Card radius 16. Botão radius 8
- Sem push, sem lista no CRM de mesas, sem deploy de Function sem o usuário pedir
- Commit só quando o usuário pedir
- Smoke sem Function nova no ar = `not-run` no item de recusa do servidor. Proibido PASS falso
- Não reverter trabalho dirty de claim, QR ou `table-card.tsx`
- Function: `node --test functions/online-orders-domain.test.cjs` e `node --check functions/online-orders.js`
- App: `cd app && npx eslint --max-warnings=0 <files>` e `npx tsc --noEmit`
- Web se `.ts`/`.tsx` web tocado: `./node_modules/.bin/eslint --fix`, `--max-warnings=0`, `./node_modules/.bin/tsc --noEmit`
- Testes app: `yarn vitest run <arquivo>`
- Trabalhar in place em `main` (preferência SDD desta sessão)

## File map

| File | Responsibility |
|------|----------------|
| `functions/online-orders-domain.js` | `evaluateTableFulfillmentTransition` |
| `functions/online-orders-domain.test.cjs` | Casos da spec §10 |
| `functions/online-orders.js` | Transação + guarda em `updateOnlineOrderStatus` |
| `app/src/lib/table-order-status.ts` | Chave i18n, `canDeliver`, itens visíveis |
| `app/src/lib/table-order-status.test.ts` | Testes do helper |
| `app/src/locales/{pt,en,es}.json` | Copy da spec §8 |
| `app/src/api/orders.ts` | `subscribeTableOrders`, `deliverTableOrder` |
| `app/src/app/(app)/table/[tableId].tsx` | Lista + Entregar |

---

### Task 1: Domínio da guarda de mesa

**Files:**
- Modify: `functions/online-orders-domain.js`
- Modify: `functions/online-orders-domain.test.cjs`

**Interfaces:**
- Consumes: nenhum helper novo
- Produces:
  - `evaluateTableFulfillmentTransition(order: { deliveryType?: string; fulfillmentStatus?: string }, nextStatus: string): { ok: true; action: 'update' | 'idempotent' } | { ok: false; code: 'failed-precondition' }`

- [ ] **Step 1: Write the failing tests**

Append to `functions/online-orders-domain.test.cjs` and import `evaluateTableFulfillmentTransition`:

```js
test('table ready to delivered is allowed', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'ready' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table preparing to delivered is denied', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'preparing' },
      'delivered'
    ),
    { ok: false, code: 'failed-precondition' }
  );
});

test('table already delivered is idempotent', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'delivered' },
      'delivered'
    ),
    { ok: true, action: 'idempotent' }
  );
});

test('table out_for_delivery is denied', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'ready' },
      'out_for_delivery'
    ),
    { ok: false, code: 'failed-precondition' }
  );
});

test('delivery ready to delivered stays allowed', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'delivery', fulfillmentStatus: 'ready' },
      'delivered'
    ),
    { ok: true, action: 'update' }
  );
});

test('table preparing to ready stays allowed', () => {
  assert.deepEqual(
    evaluateTableFulfillmentTransition(
      { deliveryType: 'table', fulfillmentStatus: 'preparing' },
      'ready'
    ),
    { ok: true, action: 'update' }
  );
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test functions/online-orders-domain.test.cjs`
Expected: FAIL `evaluateTableFulfillmentTransition` is not a function / not exported

- [ ] **Step 3: Write minimal implementation**

Add before `module.exports` in `functions/online-orders-domain.js`:

```js
function evaluateTableFulfillmentTransition(order, nextStatus) {
  const deliveryType = String(order?.deliveryType || '');
  const current = String(order?.fulfillmentStatus || '');
  const next = String(nextStatus || '');
  if (deliveryType !== 'table') {
    return { ok: true, action: 'update' };
  }
  if (next === 'out_for_delivery') {
    return { ok: false, code: 'failed-precondition' };
  }
  if (next === 'delivered') {
    if (current === 'delivered') return { ok: true, action: 'idempotent' };
    if (current === 'ready') return { ok: true, action: 'update' };
    return { ok: false, code: 'failed-precondition' };
  }
  return { ok: true, action: 'update' };
}
```

Export `evaluateTableFulfillmentTransition` in `module.exports`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test functions/online-orders-domain.test.cjs`
Expected: PASS, including the 6 new cases. Previous 19 tests still pass.

- [ ] **Step 5: Commit**

Skip. User did not ask for a commit.

---

### Task 2: Function `updateOnlineOrderStatus`

**Files:**
- Modify: `functions/online-orders.js` (import + `exports.updateOnlineOrderStatus` ~2688–2763)

**Interfaces:**
- Consumes: `evaluateTableFulfillmentTransition(order, nextStatus)`
- Produces: callable `updateOnlineOrderStatus` com guarda de mesa; retorno `{ fulfillmentStatus }`

- [ ] **Step 1: Import the helper**

Add `evaluateTableFulfillmentTransition` to the existing `require('./online-orders-domain')` destructure.

- [ ] **Step 2: Replace the body of `updateOnlineOrderStatus`**

Keep the same argument checks and `assertTenantPosAccess`. Replace get+update with:

```js
exports.updateOnlineOrderStatus = onCall(async (request) => {
  const enterpriseId = String(request.data?.enterpriseId || '').trim();
  const orderId = String(request.data?.orderId || '').trim();
  const fulfillmentStatus = String(request.data?.fulfillmentStatus || '').trim();

  if (!enterpriseId || !orderId || !VALID_FULFILLMENT_STATUSES.has(fulfillmentStatus)) {
    throw new HttpsError('invalid-argument', 'Invalid enterpriseId, orderId, or fulfillmentStatus');
  }
  assertTenantPosAccess(request, enterpriseId);

  const orderRef = db().doc(`enterprises/${enterpriseId}/onlineOrders/${orderId}`);
  const txResult = await db().runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) throw new HttpsError('not-found', 'Order not found');
    const orderData = orderSnap.data() || {};
    if (orderData.status !== 'accepted') {
      throw new HttpsError('failed-precondition', 'Only accepted orders can progress');
    }

    const verdict = evaluateTableFulfillmentTransition(orderData, fulfillmentStatus);
    if (!verdict.ok) {
      throw new HttpsError('failed-precondition', 'Table order can only be delivered from ready');
    }
    if (verdict.action === 'idempotent') {
      return { fulfillmentStatus: 'delivered', orderData, skipNotify: true };
    }

    const stageTimestamp = nowIso();
    const stageFieldMap = {
      accepted: 'acceptedAt',
      preparing: 'preparingAt',
      ready: 'readyAt',
      out_for_delivery: 'dispatchedAt',
      delivered: 'deliveredAt',
    };
    const stageField = stageFieldMap[fulfillmentStatus];
    const statusUpdate = {
      fulfillmentStatus,
      updatedAt: stageTimestamp,
    };
    if (stageField && !orderData[stageField]) {
      statusUpdate[stageField] = stageTimestamp;
    }
    tx.update(orderRef, statusUpdate);
    return { fulfillmentStatus, orderData, skipNotify: false };
  });

  if (!txResult.skipNotify) {
    const eventMap = {
      preparing: 'orderPreparing',
      out_for_delivery: 'orderOutForDelivery',
      delivered: 'orderDelivered',
    };
    const waEvent = eventMap[fulfillmentStatus];
    const orderData = txResult.orderData || {};
    if (waEvent && orderData.customerPhone) {
      const entSnap = await db().doc(`enterprises/${enterpriseId}`).get();
      if (entSnap.exists) {
        const enterprise = { id: entSnap.id, ...entSnap.data() };
        const store = enterprise.onlineStore || {};
        const storeName = String(enterprise.tradeName || enterprise.name || '');
        const statusEntrega =
          orderData.deliveryType === 'delivery'
            ? 'Seu pedido *saiu para entrega*! Fique atento ao entregador.'
            : 'Seu pedido está *pronto para retirada no balcão*!';
        const avaliacao = store.googleReviewUrl
          ? `\n\n⭐ Gostou? Avalie nossa loja:\n${store.googleReviewUrl}`
          : '';

        await dispatchEnterpriseWhatsappEvent({
          enterpriseId,
          enterprise,
          event: waEvent,
          recipientPhone: orderData.customerPhone,
          orderId,
          vars: {
            cliente: orderData.customerName || 'Cliente',
            codigo: orderData.code || orderId,
            loja: storeName,
            statusEntrega,
            avaliacao,
          },
        });
      }
    }
  }

  return { fulfillmentStatus: txResult.fulfillmentStatus };
});
```

Do not change kitchen, close-session batches, or `firestore.rules`. Do not deploy.

- [ ] **Step 3: Syntax check**

Run: `node --check functions/online-orders.js`
Expected: no output, exit 0

Run: `node --test functions/online-orders-domain.test.cjs`
Expected: PASS

- [ ] **Step 4: Commit**

Skip.

---

### Task 3: i18n e helper de status

**Files:**
- Create: `app/src/lib/table-order-status.ts`
- Create: `app/src/lib/table-order-status.test.ts`
- Modify: `app/src/locales/pt.json`
- Modify: `app/src/locales/en.json`
- Modify: `app/src/locales/es.json`

**Interfaces:**
- Consumes: `LocaleKey` de `app/src/i18n.ts`
- Produces:
  - `tableOrderStatusKey(fulfillmentStatus: string): LocaleKey`
  - `canDeliverTableOrder(fulfillmentStatus: string): boolean`
  - `visibleTableOrderItems(items: { productName: string; qty: number }[], max?: number): { shown: { productName: string; qty: number }[]; extra: number }`

- [ ] **Step 1: Write the failing test**

`app/src/lib/table-order-status.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
  canDeliverTableOrder,
  tableOrderStatusKey,
  visibleTableOrderItems,
} from './table-order-status';

describe('tableOrderStatusKey', () => {
  it('maps kitchen, ready, delivered and out_for_delivery', () => {
    expect(tableOrderStatusKey('preparing')).toBe('tables.order.preparing');
    expect(tableOrderStatusKey('accepted')).toBe('tables.order.preparing');
    expect(tableOrderStatusKey('ready')).toBe('tables.order.ready');
    expect(tableOrderStatusKey('delivered')).toBe('tables.order.delivered');
    expect(tableOrderStatusKey('out_for_delivery')).toBe('tables.order.ready');
  });
});

describe('canDeliverTableOrder', () => {
  it('allows only ready', () => {
    expect(canDeliverTableOrder('ready')).toBe(true);
    expect(canDeliverTableOrder('preparing')).toBe(false);
    expect(canDeliverTableOrder('delivered')).toBe(false);
    expect(canDeliverTableOrder('out_for_delivery')).toBe(false);
  });
});

describe('visibleTableOrderItems', () => {
  it('caps at 3 and reports extra', () => {
    const items = [
      { productName: 'A', qty: 1 },
      { productName: 'B', qty: 2 },
      { productName: 'C', qty: 1 },
      { productName: 'D', qty: 1 },
    ];
    expect(visibleTableOrderItems(items)).toEqual({
      shown: items.slice(0, 3),
      extra: 1,
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run app/src/lib/table-order-status.test.ts`
Expected: FAIL cannot find module `./table-order-status`

- [ ] **Step 3: Implement helper and locales**

`app/src/lib/table-order-status.ts`:

```ts
import type { LocaleKey } from '@/i18n';

export function tableOrderStatusKey(fulfillmentStatus: string): LocaleKey {
  if (fulfillmentStatus === 'delivered') return 'tables.order.delivered';
  if (fulfillmentStatus === 'ready' || fulfillmentStatus === 'out_for_delivery') {
    return 'tables.order.ready';
  }
  return 'tables.order.preparing';
}

export function canDeliverTableOrder(fulfillmentStatus: string): boolean {
  return fulfillmentStatus === 'ready';
}

export function visibleTableOrderItems(
  items: { productName: string; qty: number }[],
  max = 3
): { shown: { productName: string; qty: number }[]; extra: number } {
  const shown = items.slice(0, max);
  return { shown, extra: Math.max(0, items.length - shown.length) };
}
```

Add these keys to `pt.json`, `en.json`, `es.json` (keep existing keys):

pt:
```json
"tables.orders": "Pedidos",
"tables.orders.none": "Nenhum pedido",
"tables.order.preparing": "Na cozinha",
"tables.order.ready": "Pronto",
"tables.order.delivered": "Entregue",
"tables.order.deliver": "Entregar",
"tables.order.moreItems": "+{count}",
"tables.error.deliver": "Não foi possível marcar o pedido como entregue."
```

en:
```json
"tables.orders": "Orders",
"tables.orders.none": "No orders",
"tables.order.preparing": "In the kitchen",
"tables.order.ready": "Ready",
"tables.order.delivered": "Delivered",
"tables.order.deliver": "Deliver",
"tables.order.moreItems": "+{count}",
"tables.error.deliver": "Could not mark the order as delivered."
```

es:
```json
"tables.orders": "Pedidos",
"tables.orders.none": "Ningún pedido",
"tables.order.preparing": "En cocina",
"tables.order.ready": "Listo",
"tables.order.delivered": "Entregado",
"tables.order.deliver": "Entregar",
"tables.order.moreItems": "+{count}",
"tables.error.deliver": "No se pudo marcar el pedido como entregado."
```

- [ ] **Step 4: Run tests and lint**

Run: `yarn vitest run app/src/lib/table-order-status.test.ts`
Expected: PASS

Run: `cd app && npx eslint --max-warnings=0 src/lib/table-order-status.ts src/lib/table-order-status.test.ts && npx tsc --noEmit`
Expected: exit 0

- [ ] **Step 5: Commit**

Skip.

---

### Task 4: Listener e callable no app

**Files:**
- Modify: `app/src/api/orders.ts`

**Interfaces:**
- Consumes: `enterpriseCollection`, `functions` de `@/lib/firebase`
- Produces:
  - `TableOrderFulfillment`
  - `TableSessionOrder`
  - `subscribeTableOrders(enterpriseId: string, sessionIds: string[], cb: (rows: TableSessionOrder[]) => void, onError?: (err: unknown) => void): Unsubscribe`
  - `deliverTableOrder(enterpriseId: string, orderId: string): Promise<{ fulfillmentStatus: string }>`
  - `listSessionOrders` inalterado

- [ ] **Step 1: Extend `app/src/api/orders.ts`**

Keep `listSessionOrders`. Add imports: `limit`, `onSnapshot`, `Unsubscribe` as type, `httpsCallable` from `firebase/functions`, `functions` from `@/lib/firebase`. Follow app import order (type, external, `@/` , relative). Run eslint --fix after.

```ts
export type TableOrderFulfillment =
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered';

export type TableSessionOrder = {
  id: string;
  tableId: string;
  tableSessionId: string;
  code: string;
  status: string;
  fulfillmentStatus: TableOrderFulfillment;
  items: { productName: string; qty: number }[];
  createdAt: string;
};

function chunkIds(ids: string[], size: number): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

function mapTableSessionOrder(id: string, data: Record<string, unknown>): TableSessionOrder | null {
  if (String(data.status ?? '') !== 'accepted') return null;
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const fulfillment = String(data.fulfillmentStatus ?? 'preparing');
  const allowed: TableOrderFulfillment[] = [
    'accepted',
    'preparing',
    'ready',
    'out_for_delivery',
    'delivered',
  ];
  return {
    id,
    tableId: String(data.tableId ?? ''),
    tableSessionId: String(data.tableSessionId ?? ''),
    code: String(data.code ?? id),
    status: 'accepted',
    fulfillmentStatus: (allowed.includes(fulfillment as TableOrderFulfillment)
      ? fulfillment
      : 'preparing') as TableOrderFulfillment,
    items: rawItems
      .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
      .map((i) => ({
        productName: String(i.productName ?? ''),
        qty: Number(i.qty ?? 0),
      })),
    createdAt: String(data.createdAt ?? ''),
  };
}

export function subscribeTableOrders(
  enterpriseId: string,
  sessionIds: string[],
  cb: (rows: TableSessionOrder[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const unique = [...new Set(sessionIds.filter(Boolean))];
  if (!enterpriseId || unique.length === 0) {
    cb([]);
    return () => undefined;
  }

  const col = enterpriseCollection(enterpriseId, 'onlineOrders');
  const buckets = new Map<string, TableSessionOrder[]>();
  const unsubs = chunkIds(unique, 10).map((chunk) => {
    const key = chunk.join(',');
    const q = query(col, where('tableSessionId', 'in', chunk), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
          .map((d) => mapTableSessionOrder(d.id, d.data() as Record<string, unknown>))
          .filter((row): row is TableSessionOrder => row != null);
        buckets.set(key, rows);
        const merged = [...buckets.values()].flat();
        merged.sort((a, b) => {
          if (!a.createdAt && !b.createdAt) return 0;
          if (!a.createdAt) return 1;
          if (!b.createdAt) return -1;
          return a.createdAt.localeCompare(b.createdAt);
        });
        cb(merged);
      },
      (err) => {
        onError?.(err);
      }
    );
  });

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function deliverTableOrder(
  enterpriseId: string,
  orderId: string
): Promise<{ fulfillmentStatus: string }> {
  const fn = httpsCallable<
    { enterpriseId: string; orderId: string; fulfillmentStatus: 'delivered' },
    { fulfillmentStatus: string }
  >(functions, 'updateOnlineOrderStatus');
  const result = await fn({ enterpriseId, orderId, fulfillmentStatus: 'delivered' });
  return result.data;
}
```

`enterpriseId` must come from the caller session, never from the route param.

- [ ] **Step 2: Lint and typecheck**

Run: `cd app && npx eslint --fix src/api/orders.ts && npx eslint --max-warnings=0 src/api/orders.ts && npx tsc --noEmit`
Expected: exit 0

- [ ] **Step 3: Commit**

Skip.

---

### Task 5: Tela da mesa

**Files:**
- Modify: `app/src/app/(app)/table/[tableId].tsx`

**Interfaces:**
- Consumes: `subscribeTableOrders`, `deliverTableOrder`, `tableOrderStatusKey`, `canDeliverTableOrder`, `visibleTableOrderItems`, i18n keys from Task 3
- Produces: lista por comanda + Entregar só em `ready`

- [ ] **Step 1: Wire listener and UI**

On the table screen:

1. After sessions load, `sessionIds = tableSessions.map((s) => s.id)`.
2. `useEffect` on `enterpriseId` + joined session ids calls `subscribeTableOrders`. Cleanup unsubscribes. On error, set `ordersError` with `mapWriteError(..., TABLE_WRITE_ERROR_KEYS)` or `tables.error.ordersLoad`.
3. Group orders by `tableSessionId`.
4. Inside each `sessionCard`, below `sessionTop`, render `tables.orders`, then either `tables.orders.none` or order rows.
5. Row: `#${code}`, up to 3 item lines `{qty} × {productName}`, `+N` via `tables.order.moreItems` when extra > 0, status `t(tableOrderStatusKey(...))`.
6. If `canDeliverTableOrder(order.fulfillmentStatus)`, show kit `Button` `label={t('tables.order.deliver')}` `size="small"` `variant="soft"`. Disable while that `order.id` is in flight. Do **not** disable because `cashClosed`.
7. On press: `deliverTableOrder(enterpriseId, order.id)`. Failure: `Alert` on that session card with `mapWriteError` using `generic: 'tables.error.deliver'`.
8. Keep Menu blocked when cash closed. Keep existing header, alert, pré-conta, open comanda.
9. Styles: padding/gap multiples of 8 (`tokens.spacing.unit`). Status uses `color.text.secondary`. Ready status uses `color.success.dark` or `color.warning.darker` from theme tokens already on `useTheme`. No hex. Card radius stays `tokens.radius.lg`.
10. Do not edit `app/src/components/table-card.tsx`.

- [ ] **Step 2: Lint and typecheck**

Run: `cd app && npx eslint --fix "src/app/(app)/table/[tableId].tsx" && npx eslint --max-warnings=0 "src/app/(app)/table/[tableId].tsx" && npx tsc --noEmit`
Expected: exit 0

- [ ] **Step 3: Commit**

Skip.

---

### Task 6: Verificação

**Files:**
- Modify: none unless a check fails
- Test: domain, helper, lint, tsc, smoke notes

**Interfaces:**
- Consumes: Tasks 1–5 complete
- Produces: verification report in the task report; ledger notes

- [ ] **Step 1: Automated checks**

```bash
node --test functions/online-orders-domain.test.cjs
node --check functions/online-orders.js
yarn vitest run app/src/lib/table-order-status.test.ts
cd app && npx eslint --max-warnings=0 src/api/orders.ts src/lib/table-order-status.ts src/lib/table-order-status.test.ts "src/app/(app)/table/[tableId].tsx" && npx tsc --noEmit
```

Expected: domain PASS (previous + 6), vitest PASS, eslint 0, tsc 0.

Web `tsc` only if a web `.ts`/`.tsx` changed. This plan does not require web edits.

- [ ] **Step 2: Smoke**

If Expo + KDS + logged-in waiter are available, run spec §10 smoke 1–4 and record PASS/FAIL.
Item 5 (Function refuses `preparing` → `delivered`) is `not-run` until `updateOnlineOrderStatus` is deployed. Do not mark it PASS against old production Function.

If the app cannot be exercised: all smoke items `not-run`. Honest.

- [ ] **Step 3: Commit**

Skip. Do not deploy Functions unless the user asks.
