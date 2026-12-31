# Paridade visual App Expo do garçom — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar a paridade visual e funcional do app do garçom com o CRM: ícones reais, inputs/botões com estados, splash de marca, login, Account, telas de sucesso/erro, `formSheet` nativo e animações leves — sem mudar writes de mesa/PDV/caixa.

**Architecture:** Estender `app/src/components/ui` e `@erp/design-tokens`. Ícones só `MaterialCommunityIcons`. Sheets da mesa viram rotas `presentation: 'formSheet'` no Stack raiz, com rascunho em memória. Reanimated só em `transform`/`opacity`. Sem NativeBase, Tamagui, MUI, Gorhom ou `@expo/ui` BottomSheet.

**Tech Stack:** Expo SDK 58, Expo Router 58, React Native 0.88, `@expo/vector-icons`, `react-native-reanimated` 4.7.1, Firebase JS Auth, `@erp/design-tokens`.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-30-waiter-expo-visual-parity-design.md`
- App do garçom. Sem app do cliente, sem Google login, sem Ajuda/Sobre
- Foco do input: borda `text.primary`. Label persistente acima do campo
- Primary `#00A76F`. Toque ≥ 44. Radius input/botão 8. Sheet/card 16. Espaço múltiplo de 8
- Ícones: `@expo/vector-icons` + `MaterialCommunityIcons` apenas
- `formSheet`: rotas `open-comanda`, `pre-bill`, `complements`, `table-menu`. Sem rota genérica `modal`. Sem `@gorhom/bottom-sheet` nesta fatia
- Câmera PDV: `fullScreenModal`
- Não alterar Firestore, rules, preço, quantidade, caixa, FIFO ou contratos de pedido/venda
- i18n `pt` padrão; chaves novas em `pt`, `en`, `es`
- Install Expo: `npx @expo/agent-cli docs:search` depois `npx @expo/agent-cli install`
- App: `npx @expo/agent-cli typecheck` e lint no fim de cada task que mexe em `app/`
- Raiz: se `.ts`/`.tsx` da raiz mudarem: `./node_modules/.bin/eslint --fix` + `--max-warnings=0` + `./node_modules/.bin/tsc --noEmit`
- Commit só quando o usuário pedir
- Smoke nativo sem device = `not-run`. Proibido PASS falso
- Não instalar Expo na raiz Yarn

## File map

| File | Responsibility |
|------|----------------|
| `app/src/components/ui/Icon.tsx` | Mapa nome → MaterialCommunityIcons |
| `app/src/components/ui/icon-map.ts` | Mapa puro, testável no Vitest |
| `app/src/components/ui/icon-map.test.ts` | Trava nomes mínimos do mapa |
| `app/src/components/ui/text-field.tsx` | Label, foco, erro, disabled, ícone direito |
| `app/src/components/ui/button.tsx` | Variantes + loading (já existe; completar pressed) |
| `app/src/components/ui/index.ts` | Export `Icon` |
| `app/src/app/(app)/_layout.tsx` | `tabBarIcon` + cores |
| `app/src/lib/sound-preference.ts` | Chave `@waiter:soundEnabled` pura |
| `app/src/lib/sound-preference.test.ts` | Default ligado |
| `app/src/hooks/use-sound.ts` | Lê/grava preferência |
| `app/src/components/alert-banner.tsx` | Vibração só se som ligado |
| `app/src/app/(app)/account.tsx` | Lista CRM |
| `app/src/components/splash-gate.tsx` | Hide splash após fontes + sessão |
| `app/src/app/_layout.tsx` | Fontes, Stack, formSheet screens, animações |
| `app/src/app/index.tsx` | Splash in-app com logo |
| `app/src/app/login.tsx` | Logo, labels, reset, olho |
| `app/src/app/(app)/success.tsx` | Pedido enviado / venda concluída |
| `app/src/app/error.tsx` | Tela de erro |
| `app/src/components/error-boundary.tsx` | Mesmo layout de `/error` |
| `app/src/state/table-draft.ts` | Rascunho em memória por `tableId` |
| `app/src/state/table-draft.test.ts` | Isola rascunhos por mesa |
| `app/src/app/open-comanda.tsx` | formSheet abrir comanda |
| `app/src/app/table-menu.tsx` | formSheet cardápio |
| `app/src/app/complements.tsx` | formSheet complementos |
| `app/src/app/pre-bill.tsx` | formSheet pré-conta |
| `app/src/app/(app)/table/[tableId].tsx` | Navega para sheets; writes iguais |
| `app/app.json` | Splash `#00A76F` + logo |
| `app/assets/images/logo-single.png` | Logo CRM copiado |
| `app/src/locales/{pt,en,es}.json` | Chaves novas |
| `app/src/components/pos-scan-modal.tsx` | Continua câmera; pode permanecer Modal fullscreen |

---

### Task 1: Icon map + tabs

**Files:**
- Create: `app/src/components/ui/icon-map.ts`
- Create: `app/src/components/ui/icon-map.test.ts`
- Create: `app/src/components/ui/Icon.tsx`
- Modify: `app/src/components/ui/index.ts`
- Modify: `app/src/app/(app)/_layout.tsx`
- Test: `app/src/components/ui/icon-map.test.ts`

**Interfaces:**
- Consumes: nada
- Produces:
  - `ICON_MAP` com chaves `tables | alerts | pos | account | settings | sound-on | sound-off | chevron-right | logout | eye | eye-off | check | alert-circle | email | lock`
  - `IconName = keyof typeof ICON_MAP`
  - `Icon({ name, size?, color? })`

- [ ] **Step 1: Write the failing test**

Create `app/src/components/ui/icon-map.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { ICON_MAP } from './icon-map';

const REQUIRED = [
  'tables',
  'alerts',
  'pos',
  'account',
  'settings',
  'sound-on',
  'sound-off',
  'chevron-right',
  'logout',
  'eye',
  'eye-off',
  'check',
  'alert-circle',
  'email',
  'lock',
] as const;

describe('ICON_MAP', () => {
  it('has every required waiter glyph', () => {
    for (const name of REQUIRED) {
      expect(ICON_MAP[name]).toBeTruthy();
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run app/src/components/ui/icon-map.test.ts`

Expected: FAIL (`Cannot find module './icon-map'` or missing export)

- [ ] **Step 3: Install vector icons and write the map**

```bash
cd app
npx @expo/agent-cli docs:search "@expo/vector-icons MaterialCommunityIcons"
npx @expo/agent-cli install @expo/vector-icons
```

Create `app/src/components/ui/icon-map.ts`:

```ts
export const ICON_MAP = {
  tables: 'table-furniture',
  alerts: 'bell-outline',
  pos: 'cash-register',
  account: 'account-outline',
  settings: 'cog-outline',
  'sound-on': 'volume-high',
  'sound-off': 'volume-off',
  'chevron-right': 'chevron-right',
  logout: 'logout',
  eye: 'eye-outline',
  'eye-off': 'eye-off-outline',
  check: 'check',
  'alert-circle': 'alert-circle-outline',
  email: 'email-outline',
  lock: 'lock-outline',
} as const;

export type IconName = keyof typeof ICON_MAP;
```

Create `app/src/components/ui/Icon.tsx`:

```tsx
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import { useTheme } from '@/hooks/use-theme';

import { ICON_MAP, type IconName } from './icon-map';

type IconProps = {
  name: IconName;
  size?: number;
  color?: string;
};

export function Icon({ name, size = 24, color }: IconProps) {
  const { color: themeColor } = useTheme();
  return (
    <MaterialCommunityIcons
      name={ICON_MAP[name]}
      size={size}
      color={color ?? themeColor.text.primary}
    />
  );
}
```

Export from `app/src/components/ui/index.ts`:

```ts
export { Icon } from './Icon';
export type { IconName } from './icon-map';
```

- [ ] **Step 4: Wire tab icons**

In `app/src/app/(app)/_layout.tsx`, import `Icon` and set each tab:

```tsx
import { Icon } from '@/components/ui';

tabBarActiveTintColor: tokens.color.primary.main,
tabBarInactiveTintColor: color.text.secondary,
tabBarStyle: { backgroundColor: color.background.paper, minHeight: 56 },

<Tabs.Screen
  name="index"
  options={{
    tabBarLabel: t('tabs.tables'),
    title: t('tabs.tables'),
    tabBarIcon: ({ color: tint, size }) => (
      <Icon name="tables" color={String(tint)} size={size} />
    ),
  }}
/>
```

Repeat for `alerts` (`Icon name="alerts"`), `pos` (`pos`), `account` (`account`). Keep PDV `href: canPos ? undefined : null`. Auth loader: `ActivityIndicator` `color={color.primary.main}`.

- [ ] **Step 5: Run tests and Expo gates**

```bash
yarn vitest run app/src/components/ui/icon-map.test.ts
cd app && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint
```

Expected: test PASS; typecheck 0; lint 0 warnings.

- [ ] **Step 6: Commit only if the user asked**

```bash
git add app/src/components/ui/icon-map.ts app/src/components/ui/icon-map.test.ts app/src/components/ui/Icon.tsx app/src/components/ui/index.ts app/src/app/\(app\)/_layout.tsx app/package.json app/package-lock.json
git commit -m "feat(app): add MaterialCommunityIcons tab icons"
```

---

### Task 2: TextField + Button states + labeled forms

**Files:**
- Modify: `app/src/components/ui/text-field.tsx`
- Modify: `app/src/components/ui/button.tsx`
- Modify: `app/src/components/ui/index.ts`
- Modify: `app/src/app/login.tsx`
- Modify: `app/src/app/(app)/pos.tsx`
- Modify: `app/src/app/(app)/table/[tableId].tsx`
- Modify: `app/src/components/menu-list.tsx`

**Interfaces:**
- Consumes: `Icon`, `recipes.input`, tokens
- Produces:

```ts
export type TextFieldProps = Omit<TextInputProps, 'value' | 'onChangeText' | 'editable'> & {
  value: string;
  onChangeText: (text: string) => void;
  label: string;
  error?: string;
  helperText?: string;
  disabled?: boolean;
  rightIcon?: IconName;
  onRightIconPress?: () => void;
};
```

- [ ] **Step 1: Extend TextField**

Replace `app/src/components/ui/text-field.tsx` with a labeled field:

```tsx
import type { TextInputProps } from 'react-native';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useState } from 'react';

import { useTheme } from '@/hooks/use-theme';
import { hexAlpha } from '@/lib/color-alpha';

import { Icon } from './Icon';
import { Text } from './text';
import type { IconName } from './icon-map';

export type TextFieldProps = Omit<TextInputProps, 'value' | 'onChangeText' | 'editable'> & {
  value: string;
  onChangeText: (text: string) => void;
  label: string;
  error?: string;
  helperText?: string;
  disabled?: boolean;
  rightIcon?: IconName;
  onRightIconPress?: () => void;
};

export function TextField({
  value,
  onChangeText,
  label,
  error,
  helperText,
  disabled = false,
  rightIcon,
  onRightIconPress,
  placeholder,
  style,
  ...rest
}: TextFieldProps) {
  const { color, recipes, tokens } = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error
    ? color.error.main
    : focused
      ? color.text.primary
      : hexAlpha(color.grey['500'], recipes.input.borderAlpha);

  return (
    <View style={styles.container}>
      <Text variant="caption" style={{ color: color.text.secondary, marginBottom: 8 }}>
        {label}
      </Text>
      <View
        style={[
          styles.row,
          {
            minHeight: recipes.input.minHeight,
            borderRadius: recipes.input.radius,
            borderWidth: 1,
            borderColor,
            opacity: disabled ? tokens.color.action.disabledOpacity : 1,
            paddingHorizontal: 14,
          },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={color.text.disabled}
          editable={!disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[
            styles.input,
            { fontSize: recipes.input.fontSize, color: color.text.primary },
            style,
          ]}
          {...rest}
        />
        {rightIcon ? (
          <Pressable
            onPress={onRightIconPress}
            disabled={disabled}
            hitSlop={8}
            style={styles.iconHit}
            accessibilityRole="button"
          >
            <Icon name={rightIcon} color={color.text.secondary} />
          </Pressable>
        ) : null}
      </View>
      {error || helperText ? (
        <Text
          variant="caption"
          style={{ color: error ? color.error.main : color.text.secondary, marginTop: 8 }}
        >
          {error ?? helperText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, paddingVertical: 8 },
  iconHit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
```

- [ ] **Step 2: Confirm Button loading already swaps spinner**

`app/src/components/ui/button.tsx` already shows `ActivityIndicator` when `loading`. Keep variants `contained | outlined | text | soft`. Ensure `disabled || loading` blocks press. No API rename.

- [ ] **Step 3: Pass `label` on every waiter TextField**

Login, PDV (search, customerName, customerPhone), table open fields (until Task 6 moves them), menu search. Example PDV:

```tsx
<TextField
  label={t('pos.customerName')}
  value={customerName}
  onChangeText={setCustomerName}
  placeholder={t('pos.customerName')}
/>
```

Keep “Concluir venda” `disabled={!canCheckout}`.

- [ ] **Step 4: Typecheck**

```bash
cd app && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint
```

Expected: 0 errors. Every `TextField` call site has `label`.

- [ ] **Step 5: Commit only if the user asked**

---

### Task 3: Sound preference + Account list

**Files:**
- Create: `app/src/lib/sound-preference.ts`
- Create: `app/src/lib/sound-preference.test.ts`
- Create: `app/src/hooks/use-sound.ts`
- Modify: `app/src/components/alert-banner.tsx`
- Modify: `app/src/app/(app)/account.tsx`
- Modify: `app/src/locales/pt.json`, `en.json`, `es.json`

**Interfaces:**
- Consumes: AsyncStorage, `Icon`, `Chip`/`Button`
- Produces:
  - `SOUND_STORAGE_KEY = '@waiter:soundEnabled'`
  - `parseSoundEnabled(raw: string | null): boolean` — `null` ou `'1'` → `true`; `'0'` → `false`
  - `useSound(): { soundEnabled: boolean; setSoundEnabled: (next: boolean) => void }`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';

import { parseSoundEnabled, SOUND_STORAGE_KEY } from './sound-preference';

describe('parseSoundEnabled', () => {
  it('defaults to enabled', () => {
    expect(SOUND_STORAGE_KEY).toBe('@waiter:soundEnabled');
    expect(parseSoundEnabled(null)).toBe(true);
    expect(parseSoundEnabled('1')).toBe(true);
    expect(parseSoundEnabled('0')).toBe(false);
  });
});
```

- [ ] **Step 2: Run test — expect FAIL**

`yarn vitest run app/src/lib/sound-preference.test.ts`

- [ ] **Step 3: Implement preference + hook**

`sound-preference.ts`:

```ts
export const SOUND_STORAGE_KEY = '@waiter:soundEnabled';

export function parseSoundEnabled(raw: string | null): boolean {
  return raw !== '0';
}

export function serializeSoundEnabled(enabled: boolean): '1' | '0' {
  return enabled ? '1' : '0';
}
```

`use-sound.ts`: load AsyncStorage on mount; `setSoundEnabled` writes `'1'|'0'`.

- [ ] **Step 4: Gate banner vibration**

In `alert-banner.tsx`, call `Vibration.vibrate` only when `soundEnabled` is true. Banner still shows.

- [ ] **Step 5: Rebuild Account**

Scroll list:

- Header: circle avatar with initial, name, email, role chip, enterpriseId
- Row sound: `Icon` sound-on/off + `Switch` + minHeight 44
- Language chips PT/EN/ES
- Logout `Button` `variant="outlined"` `color="error"`

No Ajuda/Sobre. Role labels: admin → Administrador, gestor → Gestor, operador → Operador (i18n).

- [ ] **Step 6: Tests + typecheck**

```bash
yarn vitest run app/src/lib/sound-preference.test.ts
cd app && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint
```

---

### Task 4: Splash de marca + login + reset

**Files:**
- Copy: `public/logo/logo-single.png` → `app/assets/images/logo-single.png`
- Modify: `app/app.json` splash plugin
- Create: `app/src/components/splash-gate.tsx`
- Modify: `app/src/app/_layout.tsx`
- Modify: `app/src/app/index.tsx`
- Modify: `app/src/app/login.tsx`
- Modify: locales

**Interfaces:**
- Consumes: `useWaiterSession().loading`, fonts ready flag from root
- Produces: `SplashGate({ fontsReady: boolean })` calls `SplashScreen.hideAsync` when `fontsReady && !loading`

- [ ] **Step 1: Splash assets and app.json**

Copy logo. Set plugin:

```json
[
  "expo-splash-screen",
  {
    "backgroundColor": "#00A76F",
    "image": "./assets/images/logo-single.png",
    "imageWidth": 76
  }
]
```

Remove `#208AEF` from splash. Notification color may stay until a later visual pass; do not change FCM payload.

- [ ] **Step 2: SplashGate under SessionProvider**

Root `_layout` stops calling `hideAsync` on fonts alone. Pass `fontsReady={Boolean(fontsLoaded || fontError)}` into `SplashGate` inside `SessionProvider`.

`index.tsx` while `loading`: `View` background `tokens.color.primary.main`, centered `Image` logo. No spinner.

- [ ] **Step 3: Login UI + password reset**

Login card: logo, `TextField` email/password with labels, password `rightIcon` eye toggle, link forgot password.

```ts
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '@/lib/firebase';

async function handleForgot() {
  const trimmed = email.trim();
  if (!trimmed) {
    setError(t('login.resetNeedEmail'));
    return;
  }
  try {
    await sendPasswordResetEmail(auth, trimmed);
    setError(null);
    setInfo(t('login.resetSent'));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('too-many-requests')) {
      setError(t('login.error.tooManyRequests'));
      return;
    }
    setInfo(t('login.resetSent'));
  }
}
```

No Google button. Keep existing `signIn`.

- [ ] **Step 4: Typecheck**

`cd app && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint`

---

### Task 5: Success + Error screens

**Files:**
- Create: `app/src/app/(app)/success.tsx`
- Create: `app/src/app/error.tsx`
- Create: `app/src/components/status-screen.tsx`
- Modify: `app/src/components/error-boundary.tsx`
- Modify: `app/src/app/(app)/table/[tableId].tsx` (`handleSendKitchen` success path)
- Modify: `app/src/app/(app)/pos.tsx` (`handleCheckout` success path)
- Modify: `app/src/app/_layout.tsx` (register `error` if not auto)
- Modify: locales

**Interfaces:**
- Consumes: `SuccessKind`, `Icon`
- Produces: `StatusScreen` with icon, title, subtitle, primary + secondary actions
- Navigation:
  - table write ok → `router.replace({ pathname: '/(app)/success', params: { kind: 'table-order', tableId } })`
  - POS write ok → `router.replace({ pathname: '/(app)/success', params: { kind: 'pos-sale' } })`

- [ ] **Step 1: StatusScreen + Reanimated enter**

Animate `opacity` 0→1 and `scale` 0.9→1. Success uses `check` in `success` circle. Error uses `alert-circle`.

- [ ] **Step 2: Replace success Alerts only**

Keep error `Alert.alert` on write failure. Clear cart/notes as today before navigating to success.

- [ ] **Step 3: Error Boundary uses StatusScreen**

Retry resets boundary. Home: session user → `/(app)`, else `/login`. `/error` route uses the same screen; retry `router.replace('/')`.

- [ ] **Step 4: Typecheck**

---

### Task 6: table-draft + formSheet routes

**Files:**
- Create: `app/src/state/table-draft.ts`
- Create: `app/src/state/table-draft.test.ts`
- Create: `app/src/app/open-comanda.tsx`
- Create: `app/src/app/table-menu.tsx`
- Create: `app/src/app/complements.tsx`
- Create: `app/src/app/pre-bill.tsx`
- Modify: `app/src/app/_layout.tsx`
- Modify: `app/src/app/(app)/table/[tableId].tsx`
- Modify: `app/src/components/complements-sheet.tsx` (extract body; route hosts it)
- Modify: `app/src/components/pos-scan-modal.tsx` only if needed for fullScreen; do not convert camera to formSheet

**Interfaces:**
- Consumes: existing table write APIs
- Produces:

```ts
export type DraftCartItem = {
  key: string;
  productId: string;
  productName: string;
  productSku: string;
  unit: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  complements?: unknown;
};

export function getTableDraft(tableId: string): {
  cart: DraftCartItem[];
  notes: string;
  sessionId: string | null;
};

export function setTableDraft(tableId: string, patch: Partial<ReturnType<typeof getTableDraft>>): void;
export function clearTableDraft(tableId: string): void;
```

Use the same cart item shape already in `table/[tableId].tsx`. Do not invent a second cart model.

- [ ] **Step 1: Write failing draft test**

```ts
import { beforeEach, describe, expect, it } from 'vitest';

import { clearTableDraft, getTableDraft, setTableDraft } from './table-draft';

describe('table-draft', () => {
  beforeEach(() => {
    clearTableDraft('t1');
    clearTableDraft('t2');
  });

  it('isolates carts by tableId', () => {
    setTableDraft('t1', { notes: 'sem gelo' });
    expect(getTableDraft('t1').notes).toBe('sem gelo');
    expect(getTableDraft('t2').notes).toBe('');
  });
});
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement in-memory store** (module `Map`, no AsyncStorage)

- [ ] **Step 4: Register formSheet screens on root Stack**

```tsx
const FORM_SHEET_OPTIONS = {
  presentation: 'formSheet' as const,
  sheetGrabberVisible: true,
  sheetCornerRadius: 16,
  sheetLargestUndimmedDetentIndex: 'none' as const,
};

<Stack.Screen
  name="open-comanda"
  options={{ ...FORM_SHEET_OPTIONS, sheetAllowedDetents: [0.5, 1], sheetInitialDetentIndex: 0 }}
/>
<Stack.Screen
  name="pre-bill"
  options={{ ...FORM_SHEET_OPTIONS, sheetAllowedDetents: [0.5, 1], sheetInitialDetentIndex: 1 }}
/>
<Stack.Screen
  name="complements"
  options={{ ...FORM_SHEET_OPTIONS, sheetAllowedDetents: 'fitToContents' }}
/>
<Stack.Screen
  name="table-menu"
  options={{ ...FORM_SHEET_OPTIONS, sheetAllowedDetents: [1], sheetInitialDetentIndex: 0 }}
/>
```

Auth: each sheet reads `useWaiterSession`; if `!user` → `<Redirect href="/login" />`. Params: `tableId` required.

- [ ] **Step 5: Move modal bodies to routes**

Table screen buttons `router.push({ pathname: '/open-comanda', params: { tableId } })` etc. Remove RN `Modal` sheets for open/menu/complements/pre-bill.

Open comanda still calls `openNewTableSession`. Send kitchen still calls `submitWaiterTableOrder` then success route. Close still calls `closeTableSession`. Cash-closed checks unchanged.

Web: each sheet shows a close control that `router.back()`.

If `fitToContents` breaks complements, switch that one route to `[0.5, 1]` and record the change in the ledger. Do not install Gorhom.

- [ ] **Step 6: Tests + typecheck**

```bash
yarn vitest run app/src/state/table-draft.test.ts
cd app && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint
```

Confirm `app/package.json` has no `@gorhom/bottom-sheet`.

---

### Task 7: Route animations

**Files:**
- Modify: `app/src/app/_layout.tsx`
- Modify: `app/src/app/(app)/_layout.tsx` if nested stack exists

**Interfaces:**
- Consumes: Expo Router `animation` option
- Produces: fade on index/login/`(app)`; `slide_from_right` on table push; `fade` on success

- [ ] **Step 1: Set Stack screenOptions**

```tsx
<Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
  <Stack.Screen name="index" />
  <Stack.Screen name="login" />
  <Stack.Screen name="blocked" />
  <Stack.Screen name="(app)" />
  <Stack.Screen name="error" options={{ animation: 'fade' }} />
</Stack>
```

Table detail is inside tabs. If a nested stack is added for `table/[tableId]`, use `animation: 'slide_from_right'`. Do not animate width/height.

formSheet keeps native sheet motion; do not override with Reanimated layout.

- [ ] **Step 2: Typecheck**

---

### Task 8: i18n sweep + gates + visual verification

**Files:**
- Modify: `app/src/locales/pt.json`, `en.json`, `es.json`
- Modify: `.superpowers/sdd/progress-visual-parity.md` (create ledger)

**Interfaces:**
- Consumes: all previous tasks
- Produces: verification record

- [ ] **Step 1: Add every new key in pt/en/es**

Required keys from spec §10 plus `account.role.admin|gestor|operador`, `sheet.close`.

- [ ] **Step 2: Run gates**

```bash
yarn vitest run
./node_modules/.bin/tsc --noEmit
cd app && npx @expo/agent-cli typecheck && npx @expo/agent-cli lint
cd app && npx expo-doctor
```

If `expo-doctor` fails, write the debt; do not silence.

- [ ] **Step 3: Expo web prints**

```bash
cd app && npx expo start --web
```

Capture splash/index brand, login, mesas, PDV, Account, success, error, one formSheet route. Confirm tabs have glyphs, not triangles. Confirm primary `#00A76F`.

- [ ] **Step 4: Native smoke**

```bash
cd app && npx @expo/agent-cli smoke --ios
cd app && npx @expo/agent-cli smoke --android
```

If `NO_BOUND_DEVICE` / device none: ledger `not-run`. Do not mark OK.

- [ ] **Step 5: Parity table**

Fill `.cursor/rules/ui-parity.mdc` checklist with CRM file:line vs app file:line. List tokens and ported components including `Icon`.

- [ ] **Step 6: Commit only if the user asked**

---

## Spec coverage

| Spec | Task |
|------|------|
| §9.1 Icon + tabs | 1 |
| §9.2–9.3 TextField/Button + PDV labels | 2 |
| §9.7 Account + som | 3 |
| §9.4 Splash + login reset | 4 |
| §9.5–9.6 Success + Error | 5 |
| §6.1 formSheet + draft | 6 |
| §9.9 animations | 7 |
| §10–12 i18n, gates, smoke | 8 |
| Non-goals Google / client app / Gorhom | constraints |

## Execution note

Prior SDD slices in this repo ran in place on `main` without per-task commits unless the user asked. Keep that unless the user requests commits.
