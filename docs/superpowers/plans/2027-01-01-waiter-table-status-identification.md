# Identificação livre/ocupada no card de mesa Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cards de mesa voltam a identificar livre (verde), ocupada (amarelo) e chamada (vermelho + sino), no mesmo layout, com `R$ 0,00` em `text.secondary` e valor `> 0` em `text.primary`.

**Architecture:** O helper puro `resolveTableCardVisual` passa a devolver `statusKind` `free | occupied | alert`. `TableCard` só pinta tokens CRM a partir desse status. Sem API, rota, pacote ou mudança nativa.

**Tech Stack:** Expo SDK 58, Expo Router, React Native, `@erp/design-tokens`, Vitest na raiz.

## Global Constraints

- Spec: `docs/superpowers/specs/2027-01-01-waiter-table-status-identification-design.md`
- Só pintura e helper do card de mesa. Sem API, rules, Functions, rotas ou pacote novo
- Layout do card igual ao atual. Sem chip e sem texto Livre / Ocupada
- Livre: borda `success.light`, ícone `success.main`, caixa `success.lighter`, total `background.neutral`
- Ocupada: borda `warning.light`, ícone `warning.main`, caixa `warning.lighter`, total `warning.lighter`
- Chamada: borda `error.light`, sino `error.main`, caixa `error.lighter`. Chamada vence livre/ocupada
- Total: `tableTotal > 0` → `text.primary`; senão `text.secondary`. Sem `text.disabled`. Sem `warning.darker`
- Ocupação: `status === 'occupied'` ou `openSessionsCount > 0`
- Tokens: `useTheme()` / `@erp/design-tokens`. Sem hex novo
- i18n: sem chave nova
- Nativo: sem `app.json`, `ios/`, `android/`, sem `prebuild --clean`
- App: `npx eslint --max-warnings=0` e `npx tsc --noEmit` em `app/`
- Testes: `yarn vitest run app/src/lib/table-card-visual.test.ts` na raiz
- Commit só quando o usuário pedir
- Smoke nativo sem Simulator = `not-run`. Proibido PASS falso
- Não mexer em Alertas, PDV, Abrir comanda, `Alert.alert`, glass, push ou tab bar

## File map

| File | Responsibility |
|------|----------------|
| `app/src/lib/table-card-visual.ts` | `statusKind` free / occupied / alert; totais empty / amount |
| `app/src/lib/table-card-visual.test.ts` | Casos livre, ocupada, chamada, sessões abertas, id em branco |
| `app/src/components/table-card.tsx` | Pintura do card com tokens de status |

---

### Task 1: Helper com statusKind livre / ocupada / chamada

**Files:**
- Modify: `app/src/lib/table-card-visual.ts`
- Modify: `app/src/lib/table-card-visual.test.ts`

**Interfaces:**
- Consumes: nada
- Produces:
  - `TableCardStatusKind = 'free' | 'occupied' | 'alert'`
  - `TableCardBorderKind = TableCardStatusKind`
  - `TableCardIconKind = TableCardStatusKind`
  - `TableCardTotalKind = 'empty' | 'amount'`
  - `TableCardVisual = { hasAlert: boolean; isOccupied: boolean; statusKind: TableCardStatusKind; borderKind: TableCardBorderKind; iconKind: TableCardIconKind; totalKind: TableCardTotalKind }`
  - `resolveTableCardVisual(input: { pendingAlertId?: string | null; status: string; openSessionsCount: number; tableTotal: number }): TableCardVisual`

- [ ] **Step 1: Write the failing tests**

Replace `app/src/lib/table-card-visual.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';

import { resolveTableCardVisual } from './table-card-visual';

describe('resolveTableCardVisual', () => {
  it('marks a free table as free with empty total', () => {
    expect(
      resolveTableCardVisual({
        pendingAlertId: null,
        status: 'available',
        openSessionsCount: 0,
        tableTotal: 0,
      })
    ).toEqual({
      hasAlert: false,
      isOccupied: false,
      statusKind: 'free',
      borderKind: 'free',
      iconKind: 'free',
      totalKind: 'empty',
    });
  });

  it('marks an occupied table as occupied with amount total', () => {
    expect(
      resolveTableCardVisual({
        pendingAlertId: undefined,
        status: 'occupied',
        openSessionsCount: 2,
        tableTotal: 86.9,
      })
    ).toEqual({
      hasAlert: false,
      isOccupied: true,
      statusKind: 'occupied',
      borderKind: 'occupied',
      iconKind: 'occupied',
      totalKind: 'amount',
    });
  });

  it('treats open sessions as occupied even when status is available', () => {
    expect(
      resolveTableCardVisual({
        status: 'available',
        openSessionsCount: 1,
        tableTotal: 0,
      })
    ).toMatchObject({
      isOccupied: true,
      statusKind: 'occupied',
      borderKind: 'occupied',
      iconKind: 'occupied',
    });
  });

  it('lets a pending call win over occupied status', () => {
    expect(
      resolveTableCardVisual({
        pendingAlertId: 'alert-1',
        status: 'occupied',
        openSessionsCount: 1,
        tableTotal: 0,
      })
    ).toEqual({
      hasAlert: true,
      isOccupied: true,
      statusKind: 'alert',
      borderKind: 'alert',
      iconKind: 'alert',
      totalKind: 'empty',
    });
  });

  it('ignores a blank pending alert id', () => {
    expect(
      resolveTableCardVisual({
        pendingAlertId: '',
        status: 'available',
        openSessionsCount: 0,
        tableTotal: 0,
      })
    ).toMatchObject({
      hasAlert: false,
      statusKind: 'free',
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run from repo root:

```bash
yarn vitest run app/src/lib/table-card-visual.test.ts
```

Expected: FAIL because `statusKind` is missing and `borderKind` is still `'quiet'`

- [ ] **Step 3: Write the helper**

Replace `app/src/lib/table-card-visual.ts` with:

```ts
/**
 * Pure table-card visual state. No React Native imports (vitest-safe).
 */

export type TableCardStatusKind = 'free' | 'occupied' | 'alert';
export type TableCardBorderKind = TableCardStatusKind;
export type TableCardIconKind = TableCardStatusKind;
export type TableCardTotalKind = 'empty' | 'amount';

export type TableCardVisual = {
  hasAlert: boolean;
  isOccupied: boolean;
  statusKind: TableCardStatusKind;
  borderKind: TableCardBorderKind;
  iconKind: TableCardIconKind;
  totalKind: TableCardTotalKind;
};

export function resolveTableCardVisual(input: {
  pendingAlertId?: string | null;
  status: string;
  openSessionsCount: number;
  tableTotal: number;
}): TableCardVisual {
  const hasAlert = Boolean(input.pendingAlertId);
  const isOccupied = input.status === 'occupied' || input.openSessionsCount > 0;
  const statusKind: TableCardStatusKind = hasAlert ? 'alert' : isOccupied ? 'occupied' : 'free';

  return {
    hasAlert,
    isOccupied,
    statusKind,
    borderKind: statusKind,
    iconKind: statusKind,
    totalKind: input.tableTotal > 0 ? 'amount' : 'empty',
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
yarn vitest run app/src/lib/table-card-visual.test.ts
```

Expected: PASS, 5 tests

- [ ] **Step 5: Lint the helper**

```bash
cd app && npx eslint --fix src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts && npx eslint --max-warnings=0 src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts && npx tsc --noEmit
```

Expected: `tsc` may fail until Task 2 because `table-card.tsx` still compares `borderKind === 'alert'` against the old `'quiet' | 'alert'` union. If the only errors are in `table-card.tsx` about `'quiet'`, treat Task 1 helper lint as done and continue. Helper files themselves must have zero ESLint issues.

- [ ] **Step 6: Commit**

Skip unless the user asks. Do not commit.

---

### Task 2: Pintar o card com verde, amarelo e vermelho

**Files:**
- Modify: `app/src/components/table-card.tsx`

**Interfaces:**
- Consumes: `resolveTableCardVisual(...)` from Task 1, including `statusKind`, `borderKind`, `iconKind`, `totalKind`, `hasAlert`, `isOccupied`
- Produces: `TableCard` com a mesma props `{ table, openSessionsCount, tableTotal, onPress }`

- [ ] **Step 1: Map statusKind to CRM tokens**

In `app/src/components/table-card.tsx`, keep the existing imports. Remove `hexAlpha` if it becomes unused.

Replace the visual block at the start of `TableCard` with:

```ts
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const visual = resolveTableCardVisual({
    pendingAlertId: table.pendingAlert?.id,
    status: table.status,
    openSessionsCount,
    tableTotal,
  });
  const { hasAlert, isOccupied } = visual;
  const borderColor =
    visual.borderKind === 'alert'
      ? color.error.light
      : visual.borderKind === 'occupied'
        ? color.warning.light
        : color.success.light;
  const iconColor =
    visual.iconKind === 'alert'
      ? color.error.main
      : visual.iconKind === 'occupied'
        ? color.warning.main
        : color.success.main;
  const iconBoxBg =
    visual.iconKind === 'alert'
      ? color.error.lighter
      : visual.iconKind === 'occupied'
        ? color.warning.lighter
        : color.success.lighter;
  const totalColor = visual.totalKind === 'amount' ? color.text.primary : color.text.secondary;
```

Apply on the card and icon box:

```tsx
            borderColor,
            borderWidth: 1.5,
            flex: 1,
```

```tsx
                backgroundColor: iconBoxBg,
                borderRadius: tokens.radius.md,
```

Keep `TableAlertBell` only when `hasAlert`.

Total box:

```tsx
              backgroundColor: isOccupied ? color.warning.lighter : color.background.neutral,
                borderRadius: tokens.radius.md,
                borderWidth: hasAlert ? 1 : 0,
                borderColor: hasAlert ? color.error.light : 'transparent',
```

Keep the session-count line using `openSessionsCount` as today. Do not add Livre / Ocupada text. Do not use `text.disabled` or `warning.darker`.

Update the file header comment to say status colors for free, occupied, and pending call, with readable totals.

- [ ] **Step 2: Confirm quiet tokens and disabled totals are gone**

```bash
rg "hexAlpha|text\\.disabled|warning\\.darker|borderKind === 'quiet'" app/src/components/table-card.tsx
```

Expected: no matches

```bash
rg "success\\.|warning\\.|error\\." app/src/components/table-card.tsx
```

Expected: matches for success, warning, and error status paint

- [ ] **Step 3: Lint and typecheck**

```bash
cd app && npx eslint --fix src/components/table-card.tsx src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts && npx eslint --max-warnings=0 src/components/table-card.tsx src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 4: Commit**

Skip unless the user asks. Do not commit.

---

### Task 3: Verificação da fatia

**Files:**
- Modify: none unless lint/tsc fail
- Test: `app/src/lib/table-card-visual.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2
- Produces: fatia pronta para smoke

- [ ] **Step 1: Re-run unit tests**

```bash
yarn vitest run app/src/lib/table-card-visual.test.ts
```

Expected: PASS, 5 tests

- [ ] **Step 2: Lint and typecheck every touched file**

```bash
cd app && npx eslint --fix src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts src/components/table-card.tsx && npx eslint --max-warnings=0 src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts src/components/table-card.tsx && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 3: Simulator smoke on iPhone 17 Pro Max**

Use the existing `npx expo run:ios --device "iPhone 17 Pro Max"` session and the Expo dev client. Do not use Expo Go. Reload Metro if the bundle is stale. Native rebuild is not required.

1. Mesas dark: mesa livre com borda/ícone verdes; `R$ 0,00` legível em cinza claro.
2. Mesas dark: mesa ocupada com borda/ícone amarelos e valor `> 0` em texto principal.
3. Mesa em chamada: borda vermelha e sino, mesmo se ocupada.
4. Mesas light: os mesmos três estados, texto legível.
5. Layout do card igual: ícone, número, área, caixa de total. Sem texto Livre / Ocupada.
6. Android: `not-run` se não houver emulator.

If a screen cannot be opened, mark that item `not-run`. Do not claim PASS.

- [ ] **Step 4: Scope check**

Confirm these were not modified by this plan:

- `app/src/app/(app)/alerts.tsx`
- `app/src/app/(app)/pos.tsx`
- `app/src/app/open-comanda.tsx`
- `app/src/app/_layout.tsx`
- `app/src/app/(app)/_layout.tsx`
- `app/src/lib/push.ts`
- `app/app.json`
- `app/ios/`
- `app/android/`
- `firestore.rules`
- `functions/`
- `src/` CRM
