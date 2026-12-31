# Waiter Expo App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a native waiter app in `app/` that uses the same Firebase tenant as the ERP, plus shared domain rules in `packages/erp-core`.

**Architecture:** Pure TypeScript in `packages/erp-core` (no Firebase/UI). Expo Router app talks to Auth + Firestore. Web ERP re-exports permissions, alert copy, and table types from `erp-core`. Native FCM tokens share `members.fcmTokens`. Amplify keeps building only the Vite SPA.

**Tech Stack:** Expo (TypeScript + Expo Router), Firebase JS SDK, EAS, Vitest, existing Vite ERP, Cloud Functions `table-alerts.js`.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-30-waiter-expo-app-design.md`
- App folder: `app/` in this repo
- Shared package: `packages/erp-core` (no `firebase`, React, MUI, or Expo)
- Login: Firebase email/password; never invent `role: 'admin'` when the claim is missing
- App entry: `canAccessWaiterApp` → `admin`/`gestor` or permission `tables`
- PDV tab: `canAccessWaiterPos` → `admin`/`gestor` or (`pos` AND `batches_read`)
- Close comanda: payment `cash` | `pix` | `credit_card` | `debit_card` + optional 10% fee; sale `channel: 'table'`
- Alerts: `waiter_call`, `bill_payment_table`, `bill_payment_online`; native push + vibration including locked screen
- Closed cash: block table order, close comanda, and PDV checkout; open cash stays on ERP `/dashboard/cash`
- Devices: Android and iPhone
- Offline v1: read cache only; writes require network
- i18n: default `pt`; `pt`, `en`, `es`
- Secrets: `EXPO_PUBLIC_FIREBASE_*` / EAS Secrets; `google-services.json` and `GoogleService-Info.plist` gitignored
- Amplify builds only the Vite SPA; do not add Yarn workspaces that make root `yarn install` install Expo
- Vite alias `@erp/core` → `packages/erp-core`
- Root `tsconfig.json` must exclude `app` so `tsc --noEmit` stays on the web app
- Before finishing any web `.ts`/`.tsx`: `./node_modules/.bin/eslint --fix` + `--max-warnings=0` on touched files + `./node_modules/.bin/tsc --noEmit`
- If root `yarn.lock` or `amplify.yml` changes: `yarn check:amplify`
- Firestore paths stay English under `enterprises/{enterpriseId}/...`
- Waiter order create must satisfy `erpIsValidWaiterTableOrder`
- Do not publish to App Store / Play Store in this slice
- Commit steps in this plan run only when the user asks to commit

## File map

| File | Responsibility |
|------|----------------|
| `packages/erp-core/package.json` | Package metadata |
| `packages/erp-core/src/permissions.ts` | Roles, permission keys, waiter access |
| `packages/erp-core/src/cash.ts` | Open cash session check |
| `packages/erp-core/src/money.ts` | `roundMoney`, table session totals |
| `packages/erp-core/src/table-alert.ts` | Alert copy + vibrate pattern |
| `packages/erp-core/src/tables.ts` | `DiningTable`, `TablePendingAlert`, `TableSession` |
| `packages/erp-core/src/waiter-order.ts` | Waiter `onlineOrders` payload + rules validator |
| `packages/erp-core/src/index.ts` | Public exports |
| `packages/erp-core/src/*.test.ts` | Unit tests |
| `src/api/firestore/members.ts` | Re-export permissions from `@erp/core` |
| `src/api/firestore/tables.ts` | Re-export table types from `@erp/core` |
| `src/lib/table-alert/staff-table-alert.ts` | Re-export copy + vibrate from `@erp/core` |
| `vite.config.ts` / `vitest.config.ts` / `tsconfig.json` | Alias, tests, exclude `app` |
| `app/` | Expo project |
| `app/src/lib/firebase.ts` | Firebase init from `EXPO_PUBLIC_*` |
| `app/src/auth/*` | Session, claims, member permissions |
| `app/src/api/*` | Firestore reads/writes matching web contracts |
| `app/src/app/*` | Expo Router screens |
| `app/src/locales/{pt,en,es}.json` | UI strings |
| `functions/table-alerts.js` | Android/APNs FCM payload |
| `.gitignore` | Native Firebase files, `app/.env`, `app/node_modules` |

---

### Task 1: `erp-core` permissions (TDD)

**Files:**
- Create: `packages/erp-core/package.json`
- Create: `packages/erp-core/src/permissions.ts`
- Create: `packages/erp-core/src/permissions.test.ts`
- Create: `packages/erp-core/src/index.ts`
- Modify: `vitest.config.ts` (`include` adds `packages/erp-core/src/**/*.test.ts`)

**Interfaces:**
- Consumes: nothing
- Produces:
  - `TenantRole`, `MemberPermissionKey`
  - `DEFAULT_OPERATOR_PERMISSIONS: MemberPermissionKey[]`
  - `ALL_MEMBER_PERMISSION_KEYS: MemberPermissionKey[]`
  - `getEffectivePermissions(role?, customPermissions?): Set<MemberPermissionKey>`
  - `canAccessWaiterApp(role?, customPermissions?): boolean`
  - `canAccessWaiterPos(role?, customPermissions?): boolean`

- [ ] **Step 1: Write the failing test**

Create `packages/erp-core/package.json`:

```json
{
  "name": "@erp/core",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts"
}
```

Create `packages/erp-core/src/permissions.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
  canAccessWaiterApp,
  canAccessWaiterPos,
  getEffectivePermissions,
} from './permissions';

describe('getEffectivePermissions', () => {
  it('gives admin and gestor every key', () => {
    expect(getEffectivePermissions('admin').has('tables')).toBe(true);
    expect(getEffectivePermissions('gestor').has('dre')).toBe(true);
  });

  it('uses custom operador permissions when present', () => {
    const perms = getEffectivePermissions('operador', ['tables']);
    expect(perms.has('tables')).toBe(true);
    expect(perms.has('pos')).toBe(false);
  });

  it('falls back to default operador permissions', () => {
    const perms = getEffectivePermissions('operador', null);
    expect(perms.has('pos')).toBe(true);
    expect(perms.has('tables')).toBe(false);
  });
});

describe('canAccessWaiterApp', () => {
  it('allows admin, gestor, and operador with tables', () => {
    expect(canAccessWaiterApp('admin')).toBe(true);
    expect(canAccessWaiterApp('gestor')).toBe(true);
    expect(canAccessWaiterApp('operador', ['tables'])).toBe(true);
  });

  it('blocks operador without tables and missing role', () => {
    expect(canAccessWaiterApp('operador', ['pos'])).toBe(false);
    expect(canAccessWaiterApp(null)).toBe(false);
  });
});

describe('canAccessWaiterPos', () => {
  it('requires pos and batches_read for operador', () => {
    expect(canAccessWaiterPos('operador', ['pos', 'batches_read'])).toBe(true);
    expect(canAccessWaiterPos('operador', ['pos'])).toBe(false);
    expect(canAccessWaiterPos('admin')).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run packages/erp-core/src/permissions.test.ts`

Expected: FAIL with cannot find module `./permissions` (after vitest include is updated; if include is still only `src/**`, update include first then expect the missing module).

Update `vitest.config.ts` `include` to:

```ts
include: ['src/**/*.test.ts', 'packages/erp-core/src/**/*.test.ts'],
```

- [ ] **Step 3: Write minimal implementation**

Create `packages/erp-core/src/permissions.ts`:

```ts
export type TenantRole = 'admin' | 'gestor' | 'operador';

export type MemberPermissionKey =
  | 'pos'
  | 'tables'
  | 'customers'
  | 'cash_close'
  | 'batches_read'
  | 'products'
  | 'suppliers'
  | 'processing'
  | 'batches_write'
  | 'dre';

export const DEFAULT_OPERATOR_PERMISSIONS: MemberPermissionKey[] = [
  'pos',
  'customers',
  'cash_close',
  'batches_read',
];

export const ALL_MEMBER_PERMISSION_KEYS: MemberPermissionKey[] = [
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

export function getEffectivePermissions(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): Set<MemberPermissionKey> {
  if (role === 'admin' || role === 'gestor') {
    return new Set(ALL_MEMBER_PERMISSION_KEYS);
  }
  if (Array.isArray(customPermissions) && customPermissions.length > 0) {
    return new Set(customPermissions as MemberPermissionKey[]);
  }
  return new Set(DEFAULT_OPERATOR_PERMISSIONS);
}

export function canAccessWaiterApp(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): boolean {
  return getEffectivePermissions(role, customPermissions).has('tables');
}

export function canAccessWaiterPos(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): boolean {
  const perms = getEffectivePermissions(role, customPermissions);
  return perms.has('pos') && perms.has('batches_read');
}
```

Create `packages/erp-core/src/index.ts`:

```ts
export type { TenantRole, MemberPermissionKey } from './permissions';
export {
  ALL_MEMBER_PERMISSION_KEYS,
  DEFAULT_OPERATOR_PERMISSIONS,
  canAccessWaiterApp,
  canAccessWaiterPos,
  getEffectivePermissions,
} from './permissions';
```

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run packages/erp-core/src/permissions.test.ts`

Expected: PASS

- [ ] **Step 5: Commit** (only if the user asked)

```bash
git add packages/erp-core vitest.config.ts
git commit -m "feat(erp-core): add waiter permission helpers"
```

---

### Task 2: `erp-core` cash, money, alerts, tables, waiter payload (TDD)

**Files:**
- Create: `packages/erp-core/src/cash.ts`
- Create: `packages/erp-core/src/cash.test.ts`
- Create: `packages/erp-core/src/money.ts`
- Create: `packages/erp-core/src/money.test.ts`
- Create: `packages/erp-core/src/table-alert.ts`
- Create: `packages/erp-core/src/table-alert.test.ts`
- Create: `packages/erp-core/src/tables.ts`
- Create: `packages/erp-core/src/waiter-order.ts`
- Create: `packages/erp-core/src/waiter-order.test.ts`
- Modify: `packages/erp-core/src/index.ts`

**Interfaces:**
- Consumes: nothing from Task 1 except the package layout
- Produces:
  - `hasOpenCashSession(sessions: Array<{ status?: string }>): boolean`
  - `roundMoney(n: number): number`
  - `computeTableSessionTotals({ orderTotals, includeServiceFee }): { subtotal, serviceFeePercent, serviceFeeAmount, total }`
  - `STAFF_ALERT_VIBRATE_PATTERN: number[]` = `[220, 80, 220, 80, 420]`
  - `StaffTableAlertCopyInput`
  - `formatStaffTableAlertCopy(alert): { title: string; body: string }`
  - Types `DiningTableStatus`, `TablePendingAlert`, `DiningTable`, `TableSessionStatus`, `TableSession`
  - `isValidWaiterTableOrder(data): boolean`
  - `WaiterTableOrderItem` type

- [ ] **Step 1: Write the failing tests**

`packages/erp-core/src/cash.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { hasOpenCashSession } from './cash';

describe('hasOpenCashSession', () => {
  it('is true when any session is open', () => {
    expect(hasOpenCashSession([{ status: 'closed' }, { status: 'open' }])).toBe(true);
  });

  it('is false when none are open', () => {
    expect(hasOpenCashSession([{ status: 'closed' }])).toBe(false);
    expect(hasOpenCashSession([])).toBe(false);
  });
});
```

`packages/erp-core/src/money.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { computeTableSessionTotals, roundMoney } from './money';

describe('roundMoney', () => {
  it('rounds to cents', () => {
    expect(roundMoney(10.126)).toBe(10.13);
  });
});

describe('computeTableSessionTotals', () => {
  it('sums orders without fee', () => {
    expect(computeTableSessionTotals({ orderTotals: [10, 5.5], includeServiceFee: false })).toEqual({
      subtotal: 15.5,
      serviceFeePercent: 0,
      serviceFeeAmount: 0,
      total: 15.5,
    });
  });

  it('adds 10 percent when requested', () => {
    expect(computeTableSessionTotals({ orderTotals: [100], includeServiceFee: true })).toEqual({
      subtotal: 100,
      serviceFeePercent: 10,
      serviceFeeAmount: 10,
      total: 110,
    });
  });
});
```

`packages/erp-core/src/table-alert.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { formatStaffTableAlertCopy, STAFF_ALERT_VIBRATE_PATTERN } from './table-alert';

describe('formatStaffTableAlertCopy', () => {
  it('describes the three table alerts', () => {
    expect(formatStaffTableAlertCopy({ type: 'waiter_call', tableNumber: '01', customerName: 'Ana' })).toEqual({
      title: 'Mesa 01 está chamando o garçom',
      body: 'Solicitante: Ana',
    });
    expect(formatStaffTableAlertCopy({ type: 'bill_payment_table', tableNumber: '04', tableArea: 'Salão' })).toEqual({
      title: 'Mesa 04 pediu a conta',
      body: 'Área: Salão',
    });
    expect(formatStaffTableAlertCopy({ type: 'bill_payment_online', tableNumber: '02', waiterName: 'João' })).toEqual({
      title: 'Mesa 02 está pagando online',
      body: 'Garçom da mesa: João',
    });
  });
});

describe('STAFF_ALERT_VIBRATE_PATTERN', () => {
  it('matches the ERP pulse', () => {
    expect(STAFF_ALERT_VIBRATE_PATTERN).toEqual([220, 80, 220, 80, 420]);
  });
});
```

`packages/erp-core/src/waiter-order.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { isValidWaiterTableOrder } from './waiter-order';

const valid = {
  orderSource: 'waiter',
  deliveryType: 'table',
  items: [{ productId: 'p1' }],
  subtotal: 10,
  total: 10,
  customerName: 'Mesa 01 · Ana',
  notes: 'sem gelo',
};

describe('isValidWaiterTableOrder', () => {
  it('accepts a waiter table order', () => {
    expect(isValidWaiterTableOrder(valid)).toBe(true);
  });

  it('rejects empty items or wrong source', () => {
    expect(isValidWaiterTableOrder({ ...valid, items: [] })).toBe(false);
    expect(isValidWaiterTableOrder({ ...valid, orderSource: 'table_qr' })).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `yarn vitest run packages/erp-core/src`

Expected: FAIL, modules not found

- [ ] **Step 3: Write minimal implementation**

`packages/erp-core/src/cash.ts`:

```ts
export function hasOpenCashSession(sessions: Array<{ status?: string }>): boolean {
  return sessions.some((session) => String(session.status || '') === 'open');
}
```

`packages/erp-core/src/money.ts`:

```ts
export function roundMoney(n: number): number {
  return Math.round(Number(n || 0) * 100) / 100;
}

export function computeTableSessionTotals(input: {
  orderTotals: number[];
  includeServiceFee: boolean;
}): { subtotal: number; serviceFeePercent: number; serviceFeeAmount: number; total: number } {
  const subtotal = roundMoney(input.orderTotals.reduce((acc, value) => acc + Number(value || 0), 0));
  const serviceFeePercent = input.includeServiceFee ? 10 : 0;
  const serviceFeeAmount = input.includeServiceFee ? roundMoney(subtotal * 0.1) : 0;
  return {
    subtotal,
    serviceFeePercent,
    serviceFeeAmount,
    total: roundMoney(subtotal + serviceFeeAmount),
  };
}
```

`packages/erp-core/src/table-alert.ts`:

```ts
export const STAFF_ALERT_VIBRATE_PATTERN = [220, 80, 220, 80, 420];

export type StaffTableAlertCopyInput = {
  type?: string;
  tableNumber?: string;
  tableArea?: string;
  waiterName?: string;
  customerName?: string;
};

function tableLabel(tableNumber?: string): string {
  const number = String(tableNumber || '').trim();
  return number ? `Mesa ${number}` : 'Mesa';
}

export function formatStaffTableAlertCopy(alert: StaffTableAlertCopyInput): {
  title: string;
  body: string;
} {
  const mesa = tableLabel(alert.tableNumber);
  const type =
    alert.type === 'bill_payment_online' || alert.type === 'bill_payment_table'
      ? alert.type
      : 'waiter_call';

  let title = `${mesa} está chamando o garçom`;
  if (type === 'bill_payment_online') title = `${mesa} está pagando online`;
  if (type === 'bill_payment_table') title = `${mesa} pediu a conta`;

  const body = alert.waiterName
    ? `Garçom da mesa: ${alert.waiterName}`
    : alert.customerName
      ? `Solicitante: ${alert.customerName}`
      : alert.tableArea
        ? `Área: ${alert.tableArea}`
        : 'Aguardando atendimento na mesa';

  return { title, body };
}
```

`packages/erp-core/src/tables.ts` must declare exactly:

```ts
export type DiningTableStatus = 'available' | 'occupied' | 'closing';

export type TablePendingAlert = {
  id: string;
  type: 'waiter_call' | 'bill_payment_online' | 'bill_payment_table';
  tableId: string;
  tableNumber: string;
  tableArea?: string;
  sessionId?: string;
  waiterName?: string;
  customerName?: string;
  amount?: number;
  paymentMethod?: string;
  splitMode?: string;
  includeServiceFee?: boolean;
  createdAt: string;
};

export type DiningTable = {
  id: string;
  number: string;
  label?: string;
  area?: string;
  capacity?: number;
  qrCodeSlug: string;
  status: DiningTableStatus;
  acceptingOrders: boolean;
  activeSessionId?: string;
  waiterUid?: string;
  waiterName?: string;
  customerName?: string;
  customerPhone?: string;
  pendingAlert?: TablePendingAlert;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type TableSessionStatus = 'open' | 'closed';

export type TableSession = {
  id: string;
  tableId: string;
  tableNumber: string;
  status: TableSessionStatus;
  openedByType: 'waiter' | 'customer';
  waiterUid?: string;
  waiterName?: string;
  customerName?: string;
  customerPhone?: string;
  orderIds: string[];
  subtotal: number;
  serviceFeePercent?: number;
  serviceFeeAmount?: number;
  total: number;
  saleId?: string;
  cashSessionId?: string;
  openedAt: string;
  closedAt?: string;
  updatedAt: string;
};
```

`packages/erp-core/src/waiter-order.ts`:

```ts
export type WaiterTableOrderItem = {
  productId: string;
  productName: string;
  productSku: string;
  unit: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  complements?: unknown[];
  notes?: string;
};

export function isValidWaiterTableOrder(data: {
  orderSource?: unknown;
  deliveryType?: unknown;
  items?: unknown;
  subtotal?: unknown;
  total?: unknown;
  customerName?: unknown;
  notes?: unknown;
}): boolean {
  if (data.orderSource !== 'waiter' || data.deliveryType !== 'table') return false;
  if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 100) return false;
  if (typeof data.subtotal !== 'number' || data.subtotal < 0) return false;
  if (typeof data.total !== 'number' || data.total < 0) return false;
  if (data.customerName != null && (typeof data.customerName !== 'string' || data.customerName.length > 120)) {
    return false;
  }
  if (data.notes != null && (typeof data.notes !== 'string' || data.notes.length > 500)) return false;
  return true;
}
```

Update `packages/erp-core/src/index.ts` to export every symbol listed in **Produces**.

- [ ] **Step 4: Run tests to verify they pass**

Run: `yarn vitest run packages/erp-core/src`

Expected: PASS

- [ ] **Step 5: Commit** (only if the user asked)

```bash
git add packages/erp-core
git commit -m "feat(erp-core): add cash, totals, alerts, and table types"
```

---

### Task 3: Web re-exports and toolchain aliases

**Files:**
- Modify: `src/api/firestore/members.ts`
- Modify: `src/api/firestore/tables.ts`
- Modify: `src/lib/table-alert/staff-table-alert.ts`
- Modify: `vite.config.ts`
- Modify: `vitest.config.ts`
- Modify: `tsconfig.json`
- Test: `src/lib/table-alert/staff-table-alert.test.ts`

**Interfaces:**
- Consumes: all `@erp/core` exports from Tasks 1–2
- Produces: existing web import paths keep working (`getEffectivePermissions`, table types, `formatStaffTableAlertCopy`, `STAFF_ALERT_VIBRATE_PATTERN`)

- [ ] **Step 1: Add aliases and excludes**

In `vite.config.ts` `resolve.alias` array, add:

```ts
{
  find: '@erp/core',
  replacement: path.join(process.cwd(), 'packages/erp-core/src/index.ts'),
},
```

In `vitest.config.ts` `resolve.alias`, add `'@erp/core': path.join(process.cwd(), 'packages/erp-core/src/index.ts')`.

In `tsconfig.json`:
- add `"paths": { "@erp/core": ["packages/erp-core/src/index.ts"] }` under `compilerOptions`
- add `"app"` and `"app/**"` to `exclude`
- keep `"packages/erp-core"` included so web typecheck sees the package

- [ ] **Step 2: Re-export from web modules**

In `src/api/firestore/members.ts`:
- Keep exporting `MemberPermissionKey` (re-export from `@erp/core`)
- Replace the local `getEffectivePermissions` body with `export { getEffectivePermissions } from '@erp/core'`
- Keep `DEFAULT_OPERATOR_PERMISSIONS` as a re-export from `@erp/core` **or** keep the local constant if UI labels still need the extra fields on `ALL_MEMBER_PERMISSIONS`. Do not change `ALL_MEMBER_PERMISSIONS` labels.

In `src/api/firestore/tables.ts`, replace the local type declarations for `DiningTableStatus`, `TablePendingAlert`, `DiningTable`, `TableSessionStatus`, `TableSession` with:

```ts
export type {
  DiningTable,
  DiningTableStatus,
  TablePendingAlert,
  TableSession,
  TableSessionStatus,
} from '@erp/core';
```

Keep the rest of the Firestore functions.

In `src/lib/table-alert/staff-table-alert.ts`:

```ts
export {
  formatStaffTableAlertCopy,
  STAFF_ALERT_VIBRATE_PATTERN,
} from '@erp/core';
export type { StaffTableAlertCopyInput } from '@erp/core';
```

If `StaffTableAlertCopyInput` is not yet exported from `@erp/core`, export it from `table-alert.ts` in Task 2 as an alias of the copy input type.

Keep `staffShouldReceiveTableAlert`, `collectStaffPushTokens`, `vibrateStaffDevice`, and notification helpers in the web file.

- [ ] **Step 3: Verify web tests and types**

Run:

```bash
yarn vitest run src/lib/table-alert/staff-table-alert.test.ts packages/erp-core/src
./node_modules/.bin/eslint --fix src/api/firestore/members.ts src/api/firestore/tables.ts src/lib/table-alert/staff-table-alert.ts
./node_modules/.bin/eslint --max-warnings=0 src/api/firestore/members.ts src/api/firestore/tables.ts src/lib/table-alert/staff-table-alert.ts
./node_modules/.bin/tsc --noEmit
```

Expected: tests PASS, ESLint 0 warnings, tsc 0 errors. `app/` is not typechecked by root tsc.

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add src/api/firestore/members.ts src/api/firestore/tables.ts src/lib/table-alert/staff-table-alert.ts vite.config.ts vitest.config.ts tsconfig.json packages/erp-core
git commit -m "refactor: share waiter domain rules via erp-core"
```

---

### Task 4: Scaffold Expo app in `app/`

**Files:**
- Create: `app/` via `create-expo-app`
- Modify: `.gitignore`
- Create: `app/.env.example`
- Create: `app/metro.config.js` (watch `packages/erp-core`)
- Create: `app/eas.json`
- Modify: `app/app.json` or `app/app.config.ts`

**Interfaces:**
- Consumes: `packages/erp-core`
- Produces: Expo app that starts with `npx expo start` from `app/`

- [ ] **Step 1: Ignore native secrets**

Append to root `.gitignore`:

```
app/node_modules
app/.expo
app/dist
app/.env
app/.env.local
app/google-services.json
app/GoogleService-Info.plist
**/google-services.json
**/GoogleService-Info.plist
```

- [ ] **Step 2: Create the Expo project**

If `app/` does not exist:

```bash
npx create-expo-app@latest app --template default
```

If the folder exists and is empty, from `app/`:

```bash
npx create-expo-app@latest . --template default
```

Expected: `app/package.json` with Expo + TypeScript. Do not create a second folder named `my-app`.

- [ ] **Step 3: Metro + env example + EAS profiles**

`app/.env.example`:

```
EXPO_PUBLIC_FIREBASE_API_KEY=
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=
EXPO_PUBLIC_FIREBASE_PROJECT_ID=checkout-shop-b5bb3
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
EXPO_PUBLIC_FIREBASE_APP_ID=
EXPO_PUBLIC_FIREBASE_DATABASE_URL=
```

Copy local values from the web `.env` `VITE_FIREBASE_*` into `app/.env` (never commit `app/.env`).

`app/metro.config.js`:

```js
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '..');
const config = getDefaultConfig(projectRoot);

config.watchFolders = [path.resolve(workspaceRoot, 'packages/erp-core')];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];
config.resolver.extraNodeModules = {
  '@erp/core': path.resolve(workspaceRoot, 'packages/erp-core/src'),
};

module.exports = config;
```

`app/eas.json`:

```json
{
  "cli": { "version": ">= 16.0.0" },
  "build": {
    "development": { "developmentClient": true, "distribution": "internal" },
    "preview": { "distribution": "internal" },
    "production": {}
  }
}
```

Set app name to `ERP Garçom`, slug `erp-garcom`, iOS bundle `com.erpminimals.garcom`, Android package `com.erpminimals.garcom`. Add camera, notification, and vibration usage strings in Portuguese.

- [ ] **Step 4: Start check**

```bash
cd app && npx expo start --offline
```

Expected: Metro starts. Stop the server after the packager is ready.

- [ ] **Step 5: EAS account (implementation, not store submit)**

```bash
cd app
npx eas-cli@latest login
npx eas-cli@latest init
```

Use Expo account `fresfj@gmail.com`. Store the generated `extra.eas.projectId` in app config. Do not run `eas submit`.

- [ ] **Step 6: Commit** (only if the user asked)

```bash
git add app .gitignore
git commit -m "chore: scaffold Expo waiter app"
```

---

### Task 5: App Firebase, auth session, access gate

**Files:**
- Create: `app/src/lib/firebase.ts`
- Create: `app/src/auth/claims.ts` (copy parse helpers from `src/auth/firebase-claims.ts`)
- Create: `app/src/auth/session.tsx`
- Create: `app/src/api/member.ts`
- Create: `app/src/app/_layout.tsx` (providers)
- Create: `app/src/app/login.tsx`
- Create: `app/src/app/blocked.tsx`
- Test: `packages/erp-core` already covers access; add `app/src/auth/access.ts` wrapping core helpers

**Interfaces:**
- Consumes: `canAccessWaiterApp`, `canAccessWaiterPos`, `getEffectivePermissions`, `parseFirebaseSessionClaims`
- Produces:
  - `useWaiterSession(): { user, enterpriseId, role, permissions, canPos, loading, signIn, signOut }`
  - Login writes nothing except Firebase Auth
  - Missing `enterpriseId` or `canAccessWaiterApp === false` → `/blocked`

- [ ] **Step 1: Install Firebase in `app/`**

```bash
cd app && npx expo install firebase
```

- [ ] **Step 2: Init Firebase**

`app/src/lib/firebase.ts` initializes Auth + Firestore from `process.env.EXPO_PUBLIC_FIREBASE_*`. Enable Auth persistence with AsyncStorage (`@react-native-async-storage/async-storage` via `npx expo install`). Do not hardcode keys.

- [ ] **Step 3: Session + screens**

`signIn(email, password)` uses `signInWithEmailAndPassword`.
After login, read ID token claims. Never default missing role to `admin`.
Read `enterprises/{enterpriseId}/members/{uid}` for `permissions`, `displayName`, `active`.
If `active === false`, treat as blocked.
`signOut` then replace to `/login`.

Login UI: email, password, submit, error text. No signup.

Blocked UI: message that the account has no salon access; logout button.

- [ ] **Step 4: Manual check**

Run Expo, sign in with a `tables` user → not blocked. Sign in with operador without `tables` → blocked.

- [ ] **Step 5: Commit** (only if the user asked)

```bash
git add app
git commit -m "feat(app): add Firebase login and waiter access gate"
```

---

### Task 6: App Firestore read APIs + read cache

**Files:**
- Create: `app/src/api/paths.ts`
- Create: `app/src/api/tables.ts` (subscribe only)
- Create: `app/src/api/products.ts`
- Create: `app/src/api/cash.ts`
- Create: `app/src/api/complements.ts`
- Create: `app/src/lib/read-cache.ts`
- Test: `app/src/lib/read-cache.test.ts` run with `cd app && npx vitest` **or** put the cache helper tests in `packages/erp-core` if the helper is pure. Prefer a pure serializer in `app/src/lib/read-cache.ts` tested from root vitest by adding `app/src/**/*.test.ts` to vitest include **and** keeping `app` excluded from root tsc. Simpler: keep cache tests next to the helper and run `yarn vitest run app/src/lib/read-cache.test.ts` after adding that glob to vitest `include`.

**Interfaces:**
- Consumes: `DiningTable`, `TableSession` from `@erp/core`; `hasOpenCashSession`
- Produces:
  - `subscribeTables(enterpriseId, cb)`
  - `subscribeOpenTableSessions(enterpriseId, cb)`
  - `listActiveProducts(enterpriseId): Promise<WaiterProduct[]>`
  - `listComplementGroups(enterpriseId)`
  - `listCashSessions(enterpriseId)`
  - `saveReadCache(enterpriseId, key, value)` / `loadReadCache(...)` using AsyncStorage
  - Cache keys: `tables`, `sessions`, `products`

- [ ] **Step 1: Write cache test**

```ts
import { describe, expect, it } from 'vitest';

import { cacheStorageKey } from './read-cache';

describe('cacheStorageKey', () => {
  it('scopes cache by enterprise and key', () => {
    expect(cacheStorageKey('ent1', 'products')).toBe('waiter-cache:ent1:products');
  });
});
```

- [ ] **Step 2: Implement paths and subscriptions**

Mirror web mappers for tables/sessions (`src/api/firestore/tables.ts` `mapTable` / `mapTableSession`). Query tables `orderBy('number','asc')`. Sessions `where('status','==','open')`. Products: `active !== false`. On snapshot success, write cache. On start, hydrate UI from cache then replace with live data.

- [ ] **Step 3: Run cache test**

Run: `yarn vitest run app/src/lib/read-cache.test.ts`

Expected: PASS

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add app vitest.config.ts
git commit -m "feat(app): subscribe salon data with read cache"
```

---

### Task 7: App table write APIs

**Files:**
- Modify: `app/src/api/tables.ts`
- Create: `app/src/api/orders.ts` (read session orders)
- Test: reuse `isValidWaiterTableOrder` tests; add `app/src/api/waiter-order-payload.ts` + test for building the Firestore payload

**Interfaces:**
- Consumes: `hasOpenCashSession`, `isValidWaiterTableOrder`, `computeTableSessionTotals`, `roundMoney`
- Produces:
  - `openNewTableSession(...)` same fields as web
  - `submitWaiterTableOrder(...)` same fields as web `src/api/firestore/tables.ts`
  - `closeTableSession(...)` same sale/session/table updates as web
  - `dismissTablePendingAlert(enterpriseId, tableId)`
  - All writes first call `listCashSessions` + `hasOpenCashSession`; throw `Abra o caixa no ERP antes de continuar.` when closed
  - After close, call NFC-e enqueue if enterprise `nfceEnabled` (create `app/src/api/nfce.ts` with the same callable names `issueSaleNfce` / enqueue used by web)

- [ ] **Step 1: Write payload test**

```ts
import { describe, expect, it } from 'vitest';

import { buildWaiterOrderDoc } from './waiter-order-payload';

describe('buildWaiterOrderDoc', () => {
  it('sets kitchen fields required by rules and Kanban', () => {
    const doc = buildWaiterOrderDoc({
      code: 'MS-01-ABCD',
      tableId: 't1',
      tableNumber: '01',
      sessionId: 's1',
      waiterUid: 'u1',
      waiterName: 'Bia',
      customerName: 'Ana',
      items: [{ productId: 'p1', productName: 'Açaí', productSku: 'AC', unit: 'un', qty: 1, unitPrice: 10, lineTotal: 10 }],
      notes: 'sem granola',
      nowIso: '2026-12-30T12:00:00.000Z',
    });
    expect(doc.orderSource).toBe('waiter');
    expect(doc.deliveryType).toBe('table');
    expect(doc.fulfillmentStatus).toBe('preparing');
    expect(doc.status).toBe('accepted');
    expect(doc.customerName).toBe('Mesa 01 · Ana');
  });
});
```

- [ ] **Step 2: Implement writes by porting web functions**

Port `openNewTableSession`, `submitWaiterTableOrder`, `closeTableSession`, `dismissTablePendingAlert` from `src/api/firestore/tables.ts`. Replace `FIRESTORE` with the app instance. Keep English field names. `customerName` on the order stays `Mesa ${table.number} · ${name}` when a name exists.

`closeTableSession` payment methods: `cash` | `pix` | `credit_card` | `debit_card`.

- [ ] **Step 3: Run tests**

Run: `yarn vitest run app/src/api/waiter-order-payload.test.ts packages/erp-core/src/waiter-order.test.ts`

Expected: PASS

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add app
git commit -m "feat(app): write table sessions, kitchen orders, and close sales"
```

---

### Task 8: App PDV sale API

**Files:**
- Create: `app/src/lib/pos-fifo.ts`
- Create: `app/src/lib/pos-fifo.test.ts`
- Create: `app/src/api/sales.ts`
- Create: `app/src/lib/product-price.ts` (port `getEffectiveProductPrice` from `src/utils/product-pricing.ts`)

**Interfaces:**
- Consumes: `hasOpenCashSession`, `roundMoney`
- Produces:
  - `pickFifoBatch(batches, productId)` same rule as `src/sections/pos/pos-calculator.ts`
  - `createPosSale(enterpriseId, input)` writes `sales` `channel: 'pos'`, decrements FIFO `batches`, writes `stockMovements` `OUT`, requires open cash
  - Payment methods limited to `cash` | `pix` | `credit_card` | `debit_card`
  - No delivery, no store credit, no discount in this slice

- [ ] **Step 1: Write FIFO test**

```ts
import { describe, expect, it } from 'vitest';

import { pickFifoBatch } from './pos-fifo';

describe('pickFifoBatch', () => {
  it('picks the oldest active batch with stock', () => {
    const picked = pickFifoBatch(
      [
        { id: 'b2', productId: 'p1', remainingQty: 2, active: true, createdAt: '2026-02-01' },
        { id: 'b1', productId: 'p1', remainingQty: 1, active: true, createdAt: '2026-01-01' },
        { id: 'b3', productId: 'p1', remainingQty: 0, active: true, createdAt: '2026-01-02' },
      ],
      'p1'
    );
    expect(picked?.id).toBe('b1');
  });
});
```

- [ ] **Step 2: Port a slim `createSale`**

Follow `src/api/firestore/sales.ts` `createSale` for batch deduction and sale fields. Skip customer-debt/installment paths. If no FIFO batch exists for a tracked product, throw `Sem lote com saldo para o produto.`

- [ ] **Step 3: Run test**

Run: `yarn vitest run app/src/lib/pos-fifo.test.ts`

Expected: PASS

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add app
git commit -m "feat(app): add waiter POS sale with FIFO"
```

---

### Task 9: i18n + shell tabs

**Files:**
- Create: `app/src/locales/pt.json`
- Create: `app/src/locales/en.json`
- Create: `app/src/locales/es.json`
- Create: `app/src/i18n.ts`
- Create: `app/src/app/(app)/_layout.tsx` tab shell
- Create: `app/src/app/(app)/index.tsx` Mesas placeholder replaced in Task 10
- Create: `app/src/app/(app)/alerts.tsx`
- Create: `app/src/app/(app)/pos.tsx`
- Create: `app/src/app/(app)/account.tsx`
- Create: `app/src/components/cash-banner.tsx`

**Interfaces:**
- Consumes: `useWaiterSession`, `canPos`, cash list
- Produces: tabs Mesas / Alertas / PDV (hidden when `canPos` is false) / Conta; cash closed banner; default locale `pt`

- [ ] **Step 1: Locale files**

`pt.json` keys (mirror in `en` and `es`):

```json
{
  "tabs.tables": "Mesas",
  "tabs.alerts": "Alertas",
  "tabs.pos": "PDV",
  "tabs.account": "Conta",
  "login.title": "Entrar",
  "login.email": "E-mail",
  "login.password": "Senha",
  "login.submit": "Entrar",
  "blocked.title": "Sem acesso ao salão",
  "cash.closed": "Caixa fechado. Abra o caixa no ERP para lançar pedidos e vendas.",
  "account.logout": "Sair",
  "tables.open": "Abrir comanda",
  "tables.sendKitchen": "Enviar para cozinha",
  "tables.close": "Fechar comanda",
  "tables.attend": "Atendi",
  "pos.scan": "Ler código",
  "pos.checkout": "Concluir venda"
}
```

- [ ] **Step 2: Tab layout**

Authenticated group `(app)` redirects to `/login` when signed out and `/blocked` when access fails.
Hide PDV tab with `href: canPos ? '/pos' : null` (Expo Router) or equivalent.
Account shows name, enterprise id, language switch, logout.

- [ ] **Step 3: Commit** (only if the user asked)

```bash
git add app
git commit -m "feat(app): add i18n shell and cash banner"
```

---

### Task 10: Tables + comanda screens

**Files:**
- Modify: `app/src/app/(app)/index.tsx`
- Create: `app/src/app/(app)/table/[tableId].tsx`
- Create: `app/src/components/table-card.tsx`
- Create: `app/src/components/menu-list.tsx`
- Create: `app/src/components/complements-sheet.tsx`

**Interfaces:**
- Consumes: Task 6 reads, Task 7 writes, product price helper
- Produces: salon flow in spec §10.3–10.4

- [ ] **Step 1: Mesas grid**

Group tables by `area` (empty area → `Salão`). Card shows number, status, open session count, alert highlight. Tap → `/table/[tableId]`.

- [ ] **Step 2: Table screen**

List open sessions. Open comanda requires customer name. Menu search + photos. Complements sheet before adding when groups exist. Cart qty + notes. **Enviar para cozinha** disabled when cash closed or cart empty. Pre-bill summary. Close: payment chips + 10% switch + confirm. **Atendi** if `pendingAlert`.

Toasts for validation, closed cash, offline write failure.

- [ ] **Step 3: Manual check**

Open comanda, send order, confirm Kanban/KDS web shows preparing table order. Close with cash open; confirm `sales` `channel: 'table'`.

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add app
git commit -m "feat(app): add tables and comanda flow"
```

---

### Task 11: Alerts tab + native push

**Files:**
- Modify: `app/src/app/(app)/alerts.tsx`
- Create: `app/src/lib/push.ts`
- Create: `app/src/components/alert-banner.tsx`
- Modify: `functions/table-alerts.js`
- Modify: `app/src/app/_layout.tsx` (notification response → `/table/[tableId]`)

**Interfaces:**
- Consumes: `formatStaffTableAlertCopy`, `STAFF_ALERT_VIBRATE_PATTERN`, tables subscription
- Produces: alerts list; FCM token saved with `arrayUnion` on own member doc; function sends `android` + `apns`

- [ ] **Step 1: Install notifications**

```bash
cd app && npx expo install expo-notifications expo-device expo-constants
```

- [ ] **Step 2: Register token**

After login + notification permission, get native device push token (`getDevicePushTokenAsync`) and merge into `members/{uid}.fcmTokens`. If permission denied, skip.

Foreground handler: `Vibration.vibrate([...STAFF_ALERT_VIBRATE_PATTERN])` + in-app banner.

Notification tap: read `data.tableId` and navigate to that table.

- [ ] **Step 3: Extend FCM multicast**

In `functions/table-alerts.js` `sendEachForMulticast`, keep existing `notification`, `data`, and `webpush`. Add:

```js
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
```

- [ ] **Step 4: Manual check**

Trigger customer call from `/p/:slug/mesa/:tableCode`. Phone locked: notification + vibration. Tap opens the table.

Deploy functions only after this change: `firebase deploy --only functions --project checkout-shop-b5bb3` when the user asks to deploy.

- [ ] **Step 5: Commit** (only if the user asked)

```bash
git add app functions/table-alerts.js
git commit -m "feat: native waiter table alerts"
```

---

### Task 12: PDV screen + barcode

**Files:**
- Modify: `app/src/app/(app)/pos.tsx`
- Create: `app/src/components/pos-scan-modal.tsx`
- Create: `app/src/lib/barcode-lookup.ts`
- Create: `app/src/lib/barcode-lookup.test.ts`

**Interfaces:**
- Consumes: `canPos`, products, `createPosSale`, `getEffectiveProductPrice`, `pickFifoBatch`
- Produces: simple POS from spec §10.6; scan repeat gate 1500 ms

- [ ] **Step 1: Lookup tests**

```ts
import { describe, expect, it } from 'vitest';

import { findProductByBarcode, SCAN_REPEAT_MS, shouldAcceptScan } from './barcode-lookup';

describe('findProductByBarcode', () => {
  it('matches ean or sku', () => {
    const products = [{ id: '1', ean: '789', sku: 'ACAI', active: true }];
    expect(findProductByBarcode(products as never, '789')?.id).toBe('1');
    expect(findProductByBarcode(products as never, 'acai')?.id).toBe('1');
  });
});

describe('shouldAcceptScan', () => {
  it('blocks the same code until 1500ms or absence', () => {
    expect(SCAN_REPEAT_MS).toBe(1500);
    const first = shouldAcceptScan({ lastCode: null, lastAcceptedAt: 0, present: false }, '789', 1000);
    expect(first.accept).toBe(true);
    const again = shouldAcceptScan(first.next, '789', 1200);
    expect(again.accept).toBe(false);
  });
});
```

- [ ] **Step 2: POS UI**

Search field, scan button (`expo-camera` barcode), cart +/-, payment chips, checkout. Unknown code: toast with the code, camera stays open. Cash closed: checkout disabled.

```bash
cd app && npx expo install expo-camera
```

- [ ] **Step 3: Run tests**

Run: `yarn vitest run app/src/lib/barcode-lookup.test.ts`

Expected: PASS

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add app
git commit -m "feat(app): add waiter POS with barcode scan"
```

---

### Task 13: Verification, testers briefs, typecheck

**Files:**
- Create: `docs/superpowers/briefs/2026-12-30-waiter-app-mobile-testers.md`
- Modify: `app/package.json` scripts: `"typecheck": "tsc --noEmit"`
- Create: `app/tsconfig.json` paths for `@erp/core`

**Interfaces:**
- Consumes: all previous tasks
- Produces: green typecheck + tester brief covering spec §14

- [ ] **Step 1: Typecheck**

```bash
./node_modules/.bin/tsc --noEmit
cd app && npx tsc --noEmit
yarn vitest run packages/erp-core/src src/lib/table-alert/staff-table-alert.test.ts app/src
```

Expected: 0 tsc errors, tests PASS. Web eslint on files touched in Task 3 still `--max-warnings=0`.

- [ ] **Step 2: Write mobile-agent-testers brief**

The brief must list goals:

1. Login waiter with `tables`
2. See only this store tables
3. Open comanda, add item, send kitchen
4. Receive alert copy
5. Close comanda with PIX
6. POS barcode sale if `pos`
7. Blocked user without `tables`
8. Closed cash banner

State that agent findings are non-blocking; confirmed bugs become fixes.

- [ ] **Step 3: Smoke checklist from spec §14.5**

Record pass/fail in `.superpowers/sdd/progress.md` when executing. Do not claim done with failing smoke.

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add docs/superpowers/briefs/2026-12-30-waiter-app-mobile-testers.md app
git commit -m "docs: add waiter app tester brief"
```

---

## Spec coverage

| Spec | Task |
|------|------|
| `erp-core` permissions, cash, totals, alerts, table types, waiter order rules | 1–2 |
| Web re-exports | 3 |
| Expo scaffold, EAS profiles, gitignore secrets | 4 |
| Auth + `tables` gate | 5 |
| Read cache + salon data | 6 |
| Open/send/close comanda + NFC-e | 7 |
| PDV FIFO sale | 8 |
| i18n + tabs + cash banner | 9 |
| Tables/comanda UI | 10 |
| 3 alerts + native push | 11 |
| PDV + barcode | 12 |
| Tests, testers, acceptance | 13 |
| Store publish | out of scope |
| Shared Firestore write layer | out of scope (duplicated clients, same contract) |
