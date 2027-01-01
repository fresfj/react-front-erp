# Usabilidade e contraste no app do Garçom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cards de mesa, Alertas, steppers do PDV e Abrir comanda ficam legíveis e tocáveis só com tokens CRM: borda quieta em livre/ocupada, chamada com `error` e sino, `R$ 0,00` em `text.secondary`.

**Architecture:** Um helper puro `resolveTableCardVisual` decide os estados do card sem React Native. `TableCard` só pinta com `useTheme()`. Alertas, PDV e Abrir comanda recebem ajuste cirúrgico de layout/contraste. Sem API, rota, pacote ou mudança nativa.

**Tech Stack:** Expo SDK 58, Expo Router, React Native 0.88, `@erp/design-tokens`, Vitest na raiz.

## Global Constraints

- Spec: `docs/superpowers/specs/2027-01-01-waiter-usability-contrast-design.md`
- Só visual e toque em Mesas, Alertas, PDV (carrinho) e Abrir comanda. Sem API, rules, Functions, rotas ou pacote novo
- Cores: `useTheme()` / `@erp/design-tokens`. Sem hex novo (`#A0A0A0`, `#22C55E`, branco 0.08, foco verde)
- Card livre e ocupado: borda `hexAlpha(grey.500, recipes.input.borderAlpha)`. Chamada: borda `error.light` e sino `error.main`
- Total: `tableTotal > 0` → `text.primary`; senão `text.secondary`. Sem `text.disabled` e sem `warning.darker`
- Toque: `tokens.touch.min` (44) em iOS e Android
- Foco do input: `text.primary`. Confirmar de Abrir comanda: `primary`
- i18n: sem chave nova
- Nativo: sem `app.json`, `ios/`, `android/`, sem `prebuild --clean`
- App: `npx eslint --max-warnings=0` e `npx tsc --noEmit` em `app/`
- Testes: `yarn vitest run app/src/lib/table-card-visual.test.ts` na raiz
- Commit só quando o usuário pedir
- Smoke nativo sem Simulator = `not-run`. Proibido PASS falso
- Não instalar pacote novo
- Não mexer em `Alert.alert`, glass, push ou tab bar

## File map

| File | Responsibility |
|------|----------------|
| `app/src/lib/table-card-visual.ts` | Estados puros do card: alerta, ocupação, borda, ícone, total |
| `app/src/lib/table-card-visual.test.ts` | Casos livre, ocupada, chamada, total zero/positivo |
| `app/src/components/table-card.tsx` | Pintura do card com tokens |
| `app/src/app/(app)/alerts.tsx` | Título em 2 linhas e Atendi com largura mínima |
| `app/src/app/(app)/pos.tsx` | Contraste dos steppers `−` / `+` |
| `app/src/app/open-comanda.tsx` | Só se Confirmar/teclado divergir da spec |
| `app/src/components/ui/text-field.tsx` | Fora do diff se o foco já for `text.primary` |
| `app/src/components/menu-list.tsx` | Fora do diff; `+` já é 44 |

---

### Task 1: Helper puro dos estados do card

**Files:**
- Create: `app/src/lib/table-card-visual.ts`
- Create: `app/src/lib/table-card-visual.test.ts`

**Interfaces:**
- Consumes: nada
- Produces:
  - `TableCardBorderKind = 'quiet' | 'alert'`
  - `TableCardIconKind = 'quiet' | 'alert'`
  - `TableCardTotalKind = 'empty' | 'amount'`
  - `TableCardVisual = { hasAlert: boolean; isOccupied: boolean; borderKind: TableCardBorderKind; iconKind: TableCardIconKind; totalKind: TableCardTotalKind }`
  - `resolveTableCardVisual(input: { pendingAlertId?: string | null; status: string; openSessionsCount: number; tableTotal: number }): TableCardVisual`

- [ ] **Step 1: Write the failing test**

Create `app/src/lib/table-card-visual.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { resolveTableCardVisual } from './table-card-visual';

describe('resolveTableCardVisual', () => {
  it('keeps a free table quiet with empty total', () => {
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
      borderKind: 'quiet',
      iconKind: 'quiet',
      totalKind: 'empty',
    });
  });

  it('keeps an occupied table quiet and marks a positive total as amount', () => {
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
      borderKind: 'quiet',
      iconKind: 'quiet',
      totalKind: 'amount',
    });
  });

  it('treats open sessions as occupied even when status is available', () => {
    expect(
      resolveTableCardVisual({
        status: 'available',
        openSessionsCount: 1,
        tableTotal: 0,
      }).isOccupied
    ).toBe(true);
  });

  it('marks a pending call as alert and keeps empty total empty', () => {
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
      }).hasAlert
    ).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run from repo root:

```bash
yarn vitest run app/src/lib/table-card-visual.test.ts
```

Expected: FAIL with cannot find module `./table-card-visual`

- [ ] **Step 3: Write minimal implementation**

Create `app/src/lib/table-card-visual.ts`:

```ts
/**
 * Pure table-card visual state. No React Native imports (vitest-safe).
 */

export type TableCardBorderKind = 'quiet' | 'alert';
export type TableCardIconKind = 'quiet' | 'alert';
export type TableCardTotalKind = 'empty' | 'amount';

export type TableCardVisual = {
  hasAlert: boolean;
  isOccupied: boolean;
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

  return {
    hasAlert,
    isOccupied,
    borderKind: hasAlert ? 'alert' : 'quiet',
    iconKind: hasAlert ? 'alert' : 'quiet',
    totalKind: input.tableTotal > 0 ? 'amount' : 'empty',
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
yarn vitest run app/src/lib/table-card-visual.test.ts
```

Expected: PASS, 5 tests

- [ ] **Step 5: Lint the helper**

```bash
cd app && npx eslint --fix src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts && npx eslint --max-warnings=0 src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 6: Commit**

Skip unless the user asks. Do not commit.

---

### Task 2: Pintar o card de mesa com tokens

**Files:**
- Modify: `app/src/components/table-card.tsx`

**Interfaces:**
- Consumes: `resolveTableCardVisual(...)` from Task 1
- Produces: `TableCard` com a mesma props `{ table, openSessionsCount, tableTotal, onPress }`

- [ ] **Step 1: Point TableCard at the helper and tokens**

In `app/src/components/table-card.tsx`, add imports (keep perfectionist order: type, external, `@/components`, `@/hooks`, `@/i18n`, `@/lib`):

```ts
import { hexAlpha } from '@/lib/color-alpha';
import { resolveTableCardVisual } from '@/lib/table-card-visual';
```

Replace the visual block at the start of `TableCard` with:

```ts
  const { t } = useI18n();
  const { color, tokens, recipes } = useTheme();
  const visual = resolveTableCardVisual({
    pendingAlertId: table.pendingAlert?.id,
    status: table.status,
    openSessionsCount,
    tableTotal,
  });
  const { hasAlert, isOccupied } = visual;
  const quietBorder = hexAlpha(color.grey['500'], recipes.input.borderAlpha);
  const iconColor = visual.iconKind === 'alert' ? color.error.main : color.text.secondary;
  const iconBoxBg = visual.iconKind === 'alert' ? color.error.lighter : color.background.neutral;
  const totalColor = visual.totalKind === 'amount' ? color.text.primary : color.text.secondary;
```

Then apply:

```tsx
          {
            borderColor: visual.borderKind === 'alert' ? color.error.light : quietBorder,
            borderWidth: 1.5,
            flex: 1,
          },
```

```tsx
                backgroundColor: iconBoxBg,
```

```tsx
              backgroundColor: color.background.neutral,
                borderRadius: tokens.radius.md,
                borderWidth: hasAlert ? 1 : 0,
                borderColor: hasAlert ? color.error.light : 'transparent',
```

Keep `TableAlertBell` only when `hasAlert`. Keep `isOccupied` only for the session-count line already in the file. Do not use `color.success.*` or `color.warning.*` on this card.

Update the file header comment to say quiet free/occupied cards and alert emphasis on pending call.

- [ ] **Step 2: Confirm the old status colors are gone**

```bash
rg "success\\.|warning\\.|text\\.disabled" app/src/components/table-card.tsx
```

Expected: no matches

- [ ] **Step 3: Lint and typecheck**

```bash
cd app && npx eslint --fix src/components/table-card.tsx && npx eslint --max-warnings=0 src/components/table-card.tsx && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 4: Commit**

Skip unless the user asks. Do not commit.

---

### Task 3: Alertas — título em duas linhas e Atendi alinhado

**Files:**
- Modify: `app/src/app/(app)/alerts.tsx:185-217`

**Interfaces:**
- Consumes: `tokens.spacing.unit` from `useTheme()` (already in the screen)
- Produces: mesma lista e mesmo `handleAttend(tableId: string)`

- [ ] **Step 1: Allow two title lines and give Atendi a min width**

In the alert row, change the title to:

```tsx
                <Text variant="subtitle1" numberOfLines={2} style={{ color: color.error.main }}>
                  {copy.title}
                </Text>
```

Keep body `numberOfLines={2}`.

Replace the Atendi wrapper:

```tsx
              <View style={{ justifyContent: 'center', marginLeft: 12, minWidth: tokens.spacing.unit * 12 }}>
                <Button
                  label={t('tables.attend')}
                  onPress={() => {
                    void handleAttend(item.id);
                  }}
                  disabled={Boolean(busy)}
                  loading={busy}
                  size="small"
                />
              </View>
```

Do not change `dismissTablePendingAlert`, navigation, or `Alert.alert` on error.

- [ ] **Step 2: Lint and typecheck**

```bash
cd app && npx eslint --fix "src/app/(app)/alerts.tsx" && npx eslint --max-warnings=0 "src/app/(app)/alerts.tsx" && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 3: Commit**

Skip unless the user asks. Do not commit.

---

### Task 4: Contraste dos steppers do PDV

**Files:**
- Modify: `app/src/app/(app)/pos.tsx`

**Interfaces:**
- Consumes: `useTheme()` already used by `PosScreen` / `createStyles`
- Produces: `qtyBtn` 44×44 com fundo `background.paper` e borda grey; ícones `text.primary`

- [ ] **Step 1: Pass recipes into styles if needed**

`createStyles` today receives `(color, tokens)`. Change the call and signature to also receive `recipes` from `useTheme()`:

```ts
  const { color, tokens, recipes } = useTheme();
```

and

```ts
  const styles = useMemo(() => createStyles(color, tokens, recipes), [color, tokens, recipes]);
```

Update `createStyles` types:

```ts
function createStyles(color: ThemeColor, tokens: ThemeTokens, recipes: ThemeRecipes) {
```

Add:

```ts
type ThemeRecipes = ReturnType<typeof useTheme>['recipes'];
```

Import `hexAlpha` from `@/lib/color-alpha` if the file does not already import it.

- [ ] **Step 2: Restyle qtyBtn and icons**

```ts
    qtyBtn: {
      alignItems: 'center',
      backgroundColor: color.background.paper,
      borderColor: hexAlpha(color.grey['500'], recipes.input.borderAlpha),
      borderRadius: tokens.radius.md,
      borderWidth: 1,
      height: tokens.touch.min,
      justifyContent: 'center',
      minHeight: tokens.touch.min,
      minWidth: tokens.touch.min,
      width: tokens.touch.min,
    },
```

Change both stepper icons:

```tsx
                      <Icon color={color.text.primary} name="minus" size={18} />
```

```tsx
                      <Icon color={color.text.primary} name="plus" size={18} />
```

Do not change `setItemQty`, prices, checkout, or list padding.

- [ ] **Step 3: Lint and typecheck**

```bash
cd app && npx eslint --fix "src/app/(app)/pos.tsx" && npx eslint --max-warnings=0 "src/app/(app)/pos.tsx" && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 4: Commit**

Skip unless the user asks. Do not commit.

---

### Task 5: Conferir Abrir comanda e o cardápio

**Files:**
- Modify: `app/src/app/open-comanda.tsx` only if a check below fails
- Read: `app/src/components/ui/text-field.tsx`
- Read: `app/src/components/ui/button.tsx`
- Read: `app/src/components/menu-list.tsx`

**Interfaces:**
- Consumes: kit `TextField` focus `color.text.primary`; kit `Button` disabled opacity `tokens.color.action.disabledOpacity`
- Produces: no new API. Diff only if a check fails.

- [ ] **Step 1: Verify the current contract**

Confirm all of these are already true:

1. `open-comanda.tsx` wraps the form in `KeyboardAvoidingView` with `behavior={Platform.OS === 'ios' ? 'padding' : 'height'}`.
2. Confirm `Button` has no `color` override, so it stays `primary`.
3. Confirm `disabled` is true when `openingComanda`, `cashClosed`, missing `table`, empty name, or incomplete phone.
4. `text-field.tsx` sets focused border to `color.text.primary`.
5. `button.tsx` uses `opacity: tokens.color.action.disabledOpacity` only when `disabled || loading`.
6. `menu-list.tsx` add button uses `tokens.touch.min` for width and height.

If every item is true, leave these files unchanged.

- [ ] **Step 2: Fix only a failed check**

If keyboard wrap is missing, restore:

```tsx
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.body}
      >
```

If Confirm is not `primary`, remove any `color="success"` or hex style.

If disabled Confirm is dimmed while the form is valid, fix the `disabled={...}` expression listed in Step 1.

Do not change `openNewTableSession` or `Alert.alert` validation.

- [ ] **Step 3: Lint only if a file changed**

```bash
cd app && npx eslint --fix src/app/open-comanda.tsx && npx eslint --max-warnings=0 src/app/open-comanda.tsx && npx tsc --noEmit
```

If nothing changed, run only:

```bash
cd app && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 4: Commit**

Skip unless the user asks. Do not commit.

---

### Task 6: Verificação da fatia

**Files:**
- Modify: none unless lint/tsc fail
- Test: `app/src/lib/table-card-visual.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5
- Produces: fatia pronta para smoke

- [ ] **Step 1: Re-run unit tests**

```bash
yarn vitest run app/src/lib/table-card-visual.test.ts
```

Expected: PASS, 5 tests

- [ ] **Step 2: Lint and typecheck every touched file**

```bash
cd app && npx eslint --fix src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts src/components/table-card.tsx "src/app/(app)/alerts.tsx" "src/app/(app)/pos.tsx" && npx eslint --max-warnings=0 src/lib/table-card-visual.ts src/lib/table-card-visual.test.ts src/components/table-card.tsx "src/app/(app)/alerts.tsx" "src/app/(app)/pos.tsx" && npx tsc --noEmit
```

If Task 5 edited `open-comanda.tsx`, add that path to both eslint commands.

Expected: no warnings, no errors

Root `./node_modules/.bin/tsc --noEmit` is required because the spec/plan live at repo root docs only if a root `.ts` changed. This plan changes `app/` and markdown. Skip root tsc unless a root TypeScript file changed.

- [ ] **Step 3: Simulator smoke on iPhone 17 Pro Max**

Use the existing `npx expo run:ios --device "iPhone 17 Pro Max"` session and the Expo dev client. Do not use Expo Go. Reload Metro if the bundle is stale. Native rebuild is not required.

1. Mesas dark: mesa livre com borda quieta, sem verde; `R$ 0,00` legível em cinza claro.
2. Mesas dark: mesa ocupada com valor `> 0` em branco/`text.primary`, mesma borda quieta, sem amarelo na borda.
3. Mesa em chamada: borda `error` e sino. Abrir a mesa continua o fluxo atual.
4. Mesas light: mesmos três estados, texto legível.
5. Alertas: título longo em até duas linhas; Atendi alinhado; Atendi dispensa o alerta.
6. PDV: adicionar item, `−` / `+` 44×44 com fundo distinto do carrinho.
7. Abrir comanda: focar nome, teclado não cobre Confirmar; Confirmar desabilitado até nome+telefone válidos; habilitado em verde primary cheio.
8. Android: `not-run` se não houver emulator.

If a screen cannot be opened, mark that item `not-run`. Do not claim PASS.

- [ ] **Step 4: Scope check**

Confirm these were not modified by this plan:

- `app/src/app/_layout.tsx`
- `app/src/app/(app)/_layout.tsx`
- `app/src/lib/push.ts`
- `app/app.json`
- `app/ios/`
- `app/android/`
- `firestore.rules`
- `functions/`
- `src/` CRM

`Alert.alert` remains. Glass, push, and success-route work stay unimplemented.
