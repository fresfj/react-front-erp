# Design Tokens CRM → Expo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extrair o design system do CRM para `packages/design-tokens`, fazer o CRM ler esse pacote sem mudar o visual, e aplicar os mesmos tokens + kit RN nas telas do app do garçom em Android e iOS.

**Architecture:** Pacote TypeScript/JSON puro (`@erp/design-tokens`), no mesmo molde de `@erp/core`. CRM continua MUI e só troca a origem dos hex/medidas. App não importa MUI: tema + `app/src/components/ui/*` leem tokens e recipes. Playbook do agente fica na spec, em `ui-parity.mdc` e em `app/AGENTS.md`.

**Tech Stack:** TypeScript, Vitest, Vite alias, MUI 5 theme, Expo SDK 58 (`expo-font`, `@expo-google-fonts/public-sans`, `@expo-google-fonts/barlow`), React Native StyleSheet.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-30-design-tokens-crm-expo-design.md`
- Pacote: `packages/design-tokens` sem React, MUI, Expo ou Firebase
- Alias: `@erp/design-tokens` → `packages/design-tokens/src/index.ts`
- Fonte de verdade: `packages/design-tokens/tokens.json`
- CRM visual: `primary.main` `#00A76F`, radius `8`, Public Sans / Barlow
- App: light/dark do CRM; toque mínimo `44`; zero `#2563eb`, `#1a56db` e hex Tailwind de status nas telas do garçom
- Status mesa: available=success, occupied=info, closing=warning, alerta=error
- Controles desta fatia: button, input, card, alert, chip, sheet, tabs, typography
- Sem NativeWind, Tamagui, NativeBase, `packages/ui` dual-platform
- Sem mudar Auth, Firestore, caixa, PDV ou fluxo de mesas
- Amplify continua só o SPA Vite; sem Yarn workspace novo
- Root `tsconfig.json` continua excluindo `app/`
- Antes de concluir `.ts`/`.tsx` web/pacote: `eslint --fix` + `--max-warnings=0` + `tsc --noEmit`
- App: `npx @expo/agent-cli docs:search` antes de API Expo; install só com `npx @expo/agent-cli install`; typecheck/lint Expo no fim
- Commit steps deste plano só rodam quando o usuário pedir commit
- Se `yarn.lock` da raiz mudar: `yarn check:amplify`

## File map

| File | Responsibility |
|------|----------------|
| `packages/design-tokens/package.json` | Metadata `@erp/design-tokens` |
| `packages/design-tokens/tokens.json` | Valores canônicos |
| `packages/design-tokens/src/recipes.ts` | Recipes button/input/card/alert/chip/sheet/tabs |
| `packages/design-tokens/src/index.ts` | Export tipado |
| `packages/design-tokens/src/index.test.ts` | Trava hex e medidas |
| `tsconfig.json` / `vite.config.ts` / `vitest.config.ts` | Alias + testes |
| `app/tsconfig.json` / `app/metro.config.js` | Alias Metro |
| `src/theme/core/palette.ts` | Hex do pacote + channels MUI |
| `src/theme/core/typography.ts` | Famílias, pesos, px do pacote |
| `src/theme/create-theme.ts` | `borderRadius` do pacote |
| `src/theme/core/custom-shadows.ts` | Continua gerando CSS; cores vêm do pacote |
| `src/theme/with-settings/update-theme.ts` | Presets do pacote |
| `src/components/settings/drawer/settings-drawer.tsx` | Swatches do pacote |
| `src/sections/home/home-highlight-features.tsx` | Evita import órfão |
| `src/theme/core/colors.json` | Remover |
| `src/theme/with-settings/primary-color.json` | Remover |
| `app/src/constants/theme.ts` | Mapa light/dark dos tokens |
| `app/src/hooks/use-theme.ts` | Resolve esquema |
| `app/src/app/_layout.tsx` | Fontes + splash |
| `app/src/components/ui/*.tsx` | Kit RN |
| Telas/componentes da spec §8.3 | Consomem kit + tokens |
| `.cursor/rules/ui-parity.mdc` | Playbook |
| `app/AGENTS.md` / `AGENTS.md` | Ponteiro |

---

### Task 1: Pacote `design-tokens` (TDD)

**Files:**
- Create: `packages/design-tokens/package.json`
- Create: `packages/design-tokens/tokens.json`
- Create: `packages/design-tokens/src/recipes.ts`
- Create: `packages/design-tokens/src/index.ts`
- Create: `packages/design-tokens/src/index.test.ts`
- Modify: `vitest.config.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `tokens` (`typeof tokens.json`)
  - `recipes.button.height.{small,medium,large}` = `30 | 36 | 48`
  - `recipes.button.paddingX.contained.{small,medium,large}` = `8 | 12 | 16`
  - `DesignTokens` type

- [ ] **Step 1: Write the failing test**

Create `packages/design-tokens/src/index.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import { recipes, tokens } from './index';

describe('design tokens', () => {
  it('locks CRM brand measures', () => {
    expect(tokens.color.primary.main).toBe('#00A76F');
    expect(tokens.color.grey['500']).toBe('#919EAB');
    expect(tokens.color.success.main).toBe('#22C55E');
    expect(tokens.color.presets.cyan.main).toBe('#078DEE');
    expect(tokens.radius.md).toBe(8);
    expect(tokens.radius.lg).toBe(16);
    expect(tokens.radius.chip).toBe(10);
    expect(tokens.spacing.unit).toBe(8);
    expect(tokens.touch.min).toBe(44);
    expect(tokens.typography.fontFamily).toBe('Public Sans');
    expect(tokens.typography.fontSecondaryFamily).toBe('Barlow');
    expect(tokens.typography.scale.h1).toBe(40);
    expect(tokens.shadow.custom.light.card).toContain('145, 158, 171');
  });

  it('locks button recipe', () => {
    expect(recipes.button.height.large).toBe(48);
    expect(recipes.button.height.medium).toBe(36);
    expect(recipes.button.minTouch).toBe(44);
    expect(recipes.input.fontSize).toBe(16);
    expect(recipes.card.padding).toBe(24);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run packages/design-tokens/src/index.test.ts`

Expected: FAIL (cannot find module `./index` or tokens missing)

- [ ] **Step 3: Write package files**

`packages/design-tokens/package.json`:

```json
{
  "name": "@erp/design-tokens",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts"
}
```

`packages/design-tokens/tokens.json` — conteúdo completo:

```json
{
  "color": {
    "primary": {
      "lighter": "#C8FAD6",
      "light": "#5BE49B",
      "main": "#00A76F",
      "dark": "#007867",
      "darker": "#004B50",
      "contrastText": "#FFFFFF"
    },
    "secondary": {
      "lighter": "#EFD6FF",
      "light": "#C684FF",
      "main": "#8E33FF",
      "dark": "#5119B7",
      "darker": "#27097A",
      "contrastText": "#FFFFFF"
    },
    "info": {
      "lighter": "#CAFDF5",
      "light": "#61F3F3",
      "main": "#00B8D9",
      "dark": "#006C9C",
      "darker": "#003768",
      "contrastText": "#FFFFFF"
    },
    "success": {
      "lighter": "#D3FCD2",
      "light": "#77ED8B",
      "main": "#22C55E",
      "dark": "#118D57",
      "darker": "#065E49",
      "contrastText": "#ffffff"
    },
    "warning": {
      "lighter": "#FFF5CC",
      "light": "#FFD666",
      "main": "#FFAB00",
      "dark": "#B76E00",
      "darker": "#7A4100",
      "contrastText": "#1C252E"
    },
    "error": {
      "lighter": "#FFE9D5",
      "light": "#FFAC82",
      "main": "#FF5630",
      "dark": "#B71D18",
      "darker": "#7A0916",
      "contrastText": "#FFFFFF"
    },
    "grey": {
      "50": "#FCFDFD",
      "100": "#F9FAFB",
      "200": "#F4F6F8",
      "300": "#DFE3E8",
      "400": "#C4CDD5",
      "500": "#919EAB",
      "600": "#637381",
      "700": "#454F5B",
      "800": "#1C252E",
      "900": "#141A21"
    },
    "common": { "black": "#000000", "white": "#FFFFFF" },
    "text": {
      "light": { "primary": "#1C252E", "secondary": "#637381", "disabled": "#919EAB" },
      "dark": { "primary": "#FFFFFF", "secondary": "#919EAB", "disabled": "#637381" }
    },
    "background": {
      "light": { "paper": "#FFFFFF", "default": "#FFFFFF", "neutral": "#F4F6F8" },
      "dark": { "paper": "#1C252E", "default": "#141A21", "neutral": "#28323D" }
    },
    "action": {
      "hoverOpacity": 0.08,
      "selectedOpacity": 0.16,
      "focusOpacity": 0.24,
      "disabledOpacity": 0.48,
      "light": { "active": "#637381" },
      "dark": { "active": "#919EAB" }
    },
    "presets": {
      "cyan": {
        "lighter": "#CCF4FE",
        "light": "#68CDF9",
        "main": "#078DEE",
        "dark": "#0351AB",
        "darker": "#012972",
        "contrastText": "#FFFFFF"
      },
      "purple": {
        "lighter": "#EBD6FD",
        "light": "#B985F4",
        "main": "#7635dc",
        "dark": "#431A9E",
        "darker": "#200A69",
        "contrastText": "#FFFFFF"
      },
      "blue": {
        "lighter": "#CDE9FD",
        "light": "#6BB1F8",
        "main": "#0C68E9",
        "dark": "#063BA7",
        "darker": "#021D6F",
        "contrastText": "#FFFFFF"
      },
      "orange": {
        "lighter": "#FEF4D4",
        "light": "#FED680",
        "main": "#fda92d",
        "dark": "#B66816",
        "darker": "#793908",
        "contrastText": "#1C252E"
      },
      "red": {
        "lighter": "#FFE3D5",
        "light": "#FFC1AC",
        "main": "#FF3030",
        "dark": "#B71833",
        "darker": "#7A0930",
        "contrastText": "#FFFFFF"
      }
    }
  },
  "spacing": { "unit": 8 },
  "radius": { "sm": 6, "md": 8, "lg": 16, "chip": 10 },
  "touch": { "min": 44 },
  "typography": {
    "fontFamily": "Public Sans",
    "fontSecondaryFamily": "Barlow",
    "fontWeightLight": 300,
    "fontWeightRegular": 400,
    "fontWeightMedium": 500,
    "fontWeightSemiBold": 600,
    "fontWeightBold": 700,
    "fontWeightExtraBold": 800,
    "scale": {
      "h1": 40,
      "h2": 32,
      "h3": 24,
      "h4": 20,
      "h5": 18,
      "h6": 17,
      "subtitle1": 16,
      "subtitle2": 14,
      "body1": 16,
      "body2": 14,
      "caption": 12,
      "overline": 12,
      "button": 14
    }
  },
  "shadow": {
    "custom": {
      "light": {
        "z1": "0 1px 2px 0 rgba(145, 158, 171, 0.16)",
        "z4": "0 4px 8px 0 rgba(145, 158, 171, 0.16)",
        "z8": "0 8px 16px 0 rgba(145, 158, 171, 0.16)",
        "z12": "0 12px 24px -4px rgba(145, 158, 171, 0.16)",
        "z16": "0 16px 32px -4px rgba(145, 158, 171, 0.16)",
        "z20": "0 20px 40px -4px rgba(145, 158, 171, 0.16)",
        "z24": "0 24px 48px 0 rgba(145, 158, 171, 0.16)",
        "card": "0 0 2px 0 rgba(145, 158, 171, 0.2), 0 12px 24px -4px rgba(145, 158, 171, 0.12)",
        "dialog": "-40px 40px 80px -8px rgba(0, 0, 0, 0.24)",
        "dropdown": "0 0 2px 0 rgba(145, 158, 171, 0.24), -20px 20px 40px -4px rgba(145, 158, 171, 0.24)",
        "primary": "0 8px 16px 0 rgba(0, 167, 111, 0.24)",
        "secondary": "0 8px 16px 0 rgba(142, 51, 255, 0.24)",
        "info": "0 8px 16px 0 rgba(0, 184, 217, 0.24)",
        "success": "0 8px 16px 0 rgba(34, 197, 94, 0.24)",
        "warning": "0 8px 16px 0 rgba(255, 171, 0, 0.24)",
        "error": "0 8px 16px 0 rgba(255, 86, 48, 0.24)"
      },
      "dark": {
        "z1": "0 1px 2px 0 rgba(0, 0, 0, 0.16)",
        "z4": "0 4px 8px 0 rgba(0, 0, 0, 0.16)",
        "z8": "0 8px 16px 0 rgba(0, 0, 0, 0.16)",
        "z12": "0 12px 24px -4px rgba(0, 0, 0, 0.16)",
        "z16": "0 16px 32px -4px rgba(0, 0, 0, 0.16)",
        "z20": "0 20px 40px -4px rgba(0, 0, 0, 0.16)",
        "z24": "0 24px 48px 0 rgba(0, 0, 0, 0.16)",
        "card": "0 0 2px 0 rgba(0, 0, 0, 0.2), 0 12px 24px -4px rgba(0, 0, 0, 0.12)",
        "dialog": "-40px 40px 80px -8px rgba(0, 0, 0, 0.24)",
        "dropdown": "0 0 2px 0 rgba(0, 0, 0, 0.24), -20px 20px 40px -4px rgba(0, 0, 0, 0.24)",
        "primary": "0 8px 16px 0 rgba(0, 167, 111, 0.24)",
        "secondary": "0 8px 16px 0 rgba(142, 51, 255, 0.24)",
        "info": "0 8px 16px 0 rgba(0, 184, 217, 0.24)",
        "success": "0 8px 16px 0 rgba(34, 197, 94, 0.24)",
        "warning": "0 8px 16px 0 rgba(255, 171, 0, 0.24)",
        "error": "0 8px 16px 0 rgba(255, 86, 48, 0.24)"
      }
    },
    "native": {
      "card": {
        "ios": {
          "shadowColor": "#919EAB",
          "shadowOffset": { "width": 0, "height": 12 },
          "shadowOpacity": 0.12,
          "shadowRadius": 12
        },
        "android": { "elevation": 3 }
      }
    }
  }
}
```

`packages/design-tokens/src/recipes.ts`:

```ts
import tokens from '../tokens.json';

export const recipes = {
  button: {
    height: { small: 30, medium: 36, large: 48 },
    minTouch: tokens.touch.min,
    paddingX: {
      contained: { small: 8, medium: 12, large: 16 },
      text: { small: 4, medium: 8, large: 10 },
    },
    fontWeight: tokens.typography.fontWeightBold,
    fontSize: tokens.typography.scale.button,
    radius: tokens.radius.md,
    variants: ['contained', 'outlined', 'text', 'soft'] as const,
    softAlpha: 0.16,
  },
  input: {
    radius: tokens.radius.md,
    borderAlpha: 0.2,
    fontSize: 16,
    minHeight: tokens.touch.min,
  },
  card: {
    radius: tokens.radius.lg,
    padding: 24,
  },
  alert: {
    radius: tokens.radius.md,
    titleWeight: tokens.typography.fontWeightSemiBold,
  },
  chip: {
    radius: tokens.radius.chip,
    fontWeight: tokens.typography.fontWeightMedium,
    softAlpha: 0.16,
  },
  sheet: {
    radius: tokens.radius.lg,
    padding: 24,
  },
  tabs: {
    minHeight: 48,
    inactiveWeight: tokens.typography.fontWeightMedium,
    activeWeight: tokens.typography.fontWeightSemiBold,
    fontSize: tokens.typography.scale.body2,
  },
} as const;
```

`packages/design-tokens/src/index.ts`:

```ts
import tokensJson from '../tokens.json';

import { recipes } from './recipes';

export type DesignTokens = typeof tokensJson;
export type DesignRecipes = typeof recipes;

export const tokens: DesignTokens = tokensJson;
export { recipes };
```

- [ ] **Step 4: Point Vitest at the package**

In `vitest.config.ts`, set:

```ts
include: [
  'src/**/*.test.ts',
  'packages/erp-core/src/**/*.test.ts',
  'packages/design-tokens/src/**/*.test.ts',
  'app/src/**/*.test.ts',
],
```

Keep the existing `@erp/core` alias. Add:

```ts
'@erp/design-tokens': path.join(process.cwd(), 'packages/design-tokens/src/index.ts'),
```

- [ ] **Step 5: Run test to verify it passes**

Run: `yarn vitest run packages/design-tokens/src/index.test.ts`

Expected: PASS (2 tests)

- [ ] **Step 6: Lint the package**

Run:

```bash
./node_modules/.bin/eslint --fix packages/design-tokens/src/index.ts packages/design-tokens/src/recipes.ts packages/design-tokens/src/index.test.ts
./node_modules/.bin/eslint --max-warnings=0 packages/design-tokens/src/index.ts packages/design-tokens/src/recipes.ts packages/design-tokens/src/index.test.ts
```

Expected: 0 errors, 0 warnings

- [ ] **Step 7: Commit** (only if the user asked)

```bash
git add packages/design-tokens vitest.config.ts
git commit -m "$(cat <<'EOF'
feat: add shared CRM design tokens package

EOF
)"
```

---

### Task 2: Aliases Vite, tsconfig, Metro

**Files:**
- Modify: `tsconfig.json`
- Modify: `vite.config.ts`
- Modify: `app/tsconfig.json`
- Modify: `app/metro.config.js`

**Interfaces:**
- Consumes: `@erp/design-tokens` from Task 1
- Produces: CRM and app resolve `@erp/design-tokens`

- [ ] **Step 1: Root tsconfig path**

In `tsconfig.json` `compilerOptions.paths` add:

```json
"@erp/design-tokens": ["packages/design-tokens/src/index.ts"]
```

Keep `"@erp/core"` and keep `app` / `app/**` in `exclude`.

- [ ] **Step 2: Vite alias**

In `vite.config.ts` `resolve.alias` add:

```ts
{
  find: '@erp/design-tokens',
  replacement: path.join(process.cwd(), 'packages/design-tokens/src/index.ts'),
},
```

- [ ] **Step 3: App tsconfig + Metro**

`app/tsconfig.json` paths add:

```json
"@erp/design-tokens": ["../packages/design-tokens/src/index.ts"]
```

If Metro/tsc cannot import JSON, set `"resolveJsonModule": true` in `app/tsconfig.json`.

`app/metro.config.js` replace watch/alias block with:

```js
config.watchFolders = [
  path.resolve(workspaceRoot, 'packages/erp-core'),
  path.resolve(workspaceRoot, 'packages/design-tokens'),
];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];
config.resolver.extraNodeModules = {
  '@erp/core': path.resolve(workspaceRoot, 'packages/erp-core/src'),
  '@erp/design-tokens': path.resolve(workspaceRoot, 'packages/design-tokens/src'),
};
```

- [ ] **Step 4: Typecheck root**

Run: `./node_modules/.bin/tsc --noEmit`

Expected: exit 0

- [ ] **Step 5: Commit** (only if the user asked)

```bash
git add tsconfig.json vite.config.ts app/tsconfig.json app/metro.config.js
git commit -m "$(cat <<'EOF'
chore: alias @erp/design-tokens for web and Expo

EOF
)"
```

---

### Task 3: CRM lê o pacote

**Files:**
- Modify: `src/theme/core/palette.ts`
- Modify: `src/theme/core/typography.ts`
- Modify: `src/theme/create-theme.ts`
- Modify: `src/theme/with-settings/update-theme.ts`
- Modify: `src/components/settings/drawer/settings-drawer.tsx`
- Modify: `src/sections/home/home-highlight-features.tsx`
- Delete: `src/theme/core/colors.json`
- Delete: `src/theme/with-settings/primary-color.json`

**Interfaces:**
- Consumes: `tokens.color.*` and `tokens.typography.*` and `tokens.radius.md`
- Produces: same MUI palette channels and typography rem as today

- [ ] **Step 1: palette.ts**

Replace `import COLORS from './colors.json';` with:

```ts
import { tokens } from '@erp/design-tokens';
```

Then:

```ts
export const grey = createPaletteChannel(tokens.color.grey);
export const primary = createPaletteChannel(tokens.color.primary);
export const secondary = createPaletteChannel(tokens.color.secondary);
export const info = createPaletteChannel(tokens.color.info);
export const success = createPaletteChannel(tokens.color.success);
export const warning = createPaletteChannel(tokens.color.warning);
export const error = createPaletteChannel(tokens.color.error);
export const common = createPaletteChannel(tokens.color.common);
```

Keep text/background/action using `grey[...]` as today (`grey[800]` etc.). Values stay identical.

- [ ] **Step 2: typography.ts**

```ts
import { tokens } from '@erp/design-tokens';

export const defaultFont = tokens.typography.fontFamily;
export const primaryFont = setFont(defaultFont);
export const secondaryFont = setFont(tokens.typography.fontSecondaryFamily);
```

Replace numeric px in `pxToRem(...)` with `tokens.typography.scale.h1` … `button`. Keep `responsiveFontSizes` breakpoints unchanged. Keep `fontWeight: 800` on h1/h2 (`tokens.typography.fontWeightExtraBold`).

- [ ] **Step 3: create-theme.ts**

```ts
import { tokens } from '@erp/design-tokens';
// ...
shape: { borderRadius: tokens.radius.md },
```

- [ ] **Step 4: update-theme.ts + settings drawer + home demo**

`update-theme.ts`:

```ts
import { tokens } from '@erp/design-tokens';

const PRIMARY_COLORS = {
  default: tokens.color.primary,
  cyan: tokens.color.presets.cyan,
  purple: tokens.color.presets.purple,
  blue: tokens.color.presets.blue,
  orange: tokens.color.presets.orange,
  red: tokens.color.presets.red,
};
```

Remove `COLORS` and `PRIMARY_COLOR` JSON imports. `createPaletteChannel` still needs `Record<string, string>` — preset objects already match.

`settings-drawer.tsx`:

```ts
import { tokens } from '@erp/design-tokens';
// options:
{ name: 'default', value: tokens.color.primary.main },
{ name: 'cyan', value: tokens.color.presets.cyan.main },
{ name: 'purple', value: tokens.color.presets.purple.main },
{ name: 'blue', value: tokens.color.presets.blue.main },
{ name: 'orange', value: tokens.color.presets.orange.main },
{ name: 'red', value: tokens.color.presets.red.main },
```

`home-highlight-features.tsx` lines 152–156 today read `PRIMARY_COLOR.cyan.light` / `.dark` (and purple, blue, orange, red). Replace with:

```ts
import { tokens } from '@erp/design-tokens';

`linear-gradient(180deg, ${tokens.color.presets.cyan.light}, ${tokens.color.presets.cyan.dark})`,
`linear-gradient(180deg, ${tokens.color.presets.purple.light}, ${tokens.color.presets.purple.dark})`,
`linear-gradient(180deg, ${tokens.color.presets.blue.light}, ${tokens.color.presets.blue.dark})`,
`linear-gradient(180deg, ${tokens.color.presets.orange.light}, ${tokens.color.presets.orange.dark})`,
`linear-gradient(180deg, ${tokens.color.presets.red.light}, ${tokens.color.presets.red.dark})`,
```

- [ ] **Step 5: Delete JSON originals**

Delete `src/theme/core/colors.json` and `src/theme/with-settings/primary-color.json`.

Grep leftover:

```bash
rg "theme/core/colors.json|primary-color.json" src
```

Expected: no matches

- [ ] **Step 6: Lint + tsc**

```bash
./node_modules/.bin/eslint --fix src/theme/core/palette.ts src/theme/core/typography.ts src/theme/create-theme.ts src/theme/with-settings/update-theme.ts src/components/settings/drawer/settings-drawer.tsx src/sections/home/home-highlight-features.tsx
./node_modules/.bin/eslint --max-warnings=0 src/theme/core/palette.ts src/theme/core/typography.ts src/theme/create-theme.ts src/theme/with-settings/update-theme.ts src/components/settings/drawer/settings-drawer.tsx src/sections/home/home-highlight-features.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: 0 warnings, tsc exit 0

- [ ] **Step 7: Commit** (only if the user asked)

```bash
git add src/theme src/components/settings/drawer/settings-drawer.tsx src/sections/home/home-highlight-features.tsx
git commit -m "$(cat <<'EOF'
refactor: CRM theme reads shared design tokens

EOF
)"
```

---

### Task 4: Tema e fontes do app

**Files:**
- Modify: `app/package.json` (via agent-cli install)
- Modify: `app/src/constants/theme.ts`
- Modify: `app/src/hooks/use-theme.ts`
- Modify: `app/src/app/_layout.tsx`
- Modify: `app/src/components/themed-text.tsx` (if still reachable)
- Modify: `app/src/components/themed-view.tsx` (if still reachable)

**Interfaces:**
- Consumes: `tokens`, `recipes`
- Produces:
  - `useTheme()` returns `{ scheme, color, tokens, recipes }`
  - `color.primary.main`, `color.text.primary`, `color.background.default`, `color.grey`

- [ ] **Step 1: Confirm Expo font API**

Run: `npx @expo/agent-cli docs:search fonts`

Then from `app/`:

```bash
npx @expo/agent-cli install @expo-google-fonts/public-sans @expo-google-fonts/barlow
```

Do not yarn-add these at repo root.

- [ ] **Step 2: Replace `app/src/constants/theme.ts`**

```ts
import { recipes, tokens } from '@erp/design-tokens';

export type ColorSchemeName = 'light' | 'dark';

export function getThemeColors(scheme: ColorSchemeName) {
  return {
    primary: tokens.color.primary,
    secondary: tokens.color.secondary,
    info: tokens.color.info,
    success: tokens.color.success,
    warning: tokens.color.warning,
    error: tokens.color.error,
    grey: tokens.color.grey,
    common: tokens.color.common,
    text: tokens.color.text[scheme],
    background: tokens.color.background[scheme],
    action: {
      ...tokens.color.action,
      active: tokens.color.action[scheme].active,
    },
  };
}

export { recipes, tokens };
```

Remove Expo template `Colors`, `Fonts`, `Spacing`. Update every current importer:

- `app/src/hooks/use-theme.ts` (Task 4 step 3)
- `app/src/components/themed-text.tsx` — drop `ThemeColor`; `code` uses `Platform` monospace `'ui-monospace'` / `'monospace'`; default color `useTheme().color.text.primary`
- `app/src/components/themed-view.tsx` — background `useTheme().color.background.default`
- `app/src/components/web-badge.tsx`, `hint-row.tsx`, `ui/collapsible.tsx` — replace `Spacing.half/one/two/three/four/five` with `2/4/8/16/24/32` from `tokens.spacing.unit * n` (`half` stays `2`)
- `app/src/components/app-tabs.tsx` and `app-tabs.web.tsx` — `Colors[scheme].text` → `getThemeColors(scheme).text.primary`; `background` → `background.default`; `backgroundElement` → `background.neutral`; `backgroundSelected` → `hexAlpha(tokens.color.grey[500], 0.16)`
- Keep `MaxContentWidth` and `BottomTabInset` in `theme.ts` if tabs still import them

- [ ] **Step 3: `use-theme.ts`**

```ts
import { recipes, tokens } from '@erp/design-tokens';

import { getThemeColors, type ColorSchemeName } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function useTheme() {
  const scheme: ColorSchemeName = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { scheme, color: getThemeColors(scheme), tokens, recipes };
}
```

- [ ] **Step 4: Load fonts in root layout**

In `app/src/app/_layout.tsx`:

```tsx
import {
  Barlow_700Bold,
  Barlow_800ExtraBold,
  useFonts as useBarlow,
} from '@expo-google-fonts/barlow';
import {
  PublicSans_400Regular,
  PublicSans_500Medium,
  PublicSans_600SemiBold,
  PublicSans_700Bold,
  useFonts as usePublicSans,
} from '@expo-google-fonts/public-sans';
```

Use the exact export names from the installed packages after `docs:search`. Keep splash until both families load. If load fails, hide splash and continue with system font.

Keep existing notification wiring. Replace Expo Router `DarkTheme`/`DefaultTheme` paper colors with `tokens.color.background[scheme].default` and `tokens.color.primary.main` if ThemeProvider still wraps navigation.

- [ ] **Step 5: App typecheck**

Run: `npx @expo/agent-cli typecheck` from `app/`

Expected: exit 0 after fixing leftover `Colors` / `Fonts` / `Spacing` imports.

- [ ] **Step 6: Commit** (only if the user asked)

```bash
git add app/package.json app/package-lock.json app/src/constants/theme.ts app/src/hooks/use-theme.ts app/src/app/_layout.tsx app/src/components/themed-text.tsx app/src/components/themed-view.tsx
git commit -m "$(cat <<'EOF'
feat: Expo app theme reads CRM design tokens

EOF
)"
```

---

### Task 5: Kit UI React Native

**Files:**
- Create: `app/src/components/ui/button.tsx`
- Create: `app/src/components/ui/text-field.tsx`
- Create: `app/src/components/ui/card.tsx`
- Create: `app/src/components/ui/alert.tsx`
- Create: `app/src/components/ui/chip.tsx`
- Create: `app/src/components/ui/sheet.tsx`
- Create: `app/src/components/ui/text.tsx`
- Create: `app/src/components/ui/index.ts`
- Create: `app/src/lib/color-alpha.ts`

**Interfaces:**
- Consumes: `useTheme()`, `recipes`, `tokens.touch.min`
- Produces:
  - `Button` props: `{ label, onPress, variant?: 'contained'|'outlined'|'text'|'soft', color?: 'primary'|'inherit'|'error', size?: 'small'|'medium'|'large', disabled?, loading? }`
  - `TextField` props: `{ value, onChangeText, placeholder?, secureTextEntry?, ...TextInput props }`
  - `Card` props: `{ children, style? }`
  - `Alert` props: `{ severity: 'success'|'info'|'warning'|'error', children }`
  - `Chip` props: `{ label, color: 'success'|'info'|'warning'|'error'|'primary' }`
  - `Sheet` props: `{ visible, onClose, title?, children }`
  - `Text` props: `{ variant: 'h4'|'h5'|'h6'|'subtitle1'|'subtitle2'|'body1'|'body2'|'caption'|'button', children }`

- [ ] **Step 1: Alpha helper**

`app/src/lib/color-alpha.ts`:

```ts
export function hexAlpha(hex: string, alpha: number): string {
  const raw = hex.replace('#', '');
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
```

- [ ] **Step 2: Implement kit files**

`text.tsx`: map variant → `tokens.typography.scale` + weight; h1–h3 use `fontFamily: 'Barlow_700Bold'` (h1/h2 ExtraBold); others `'PublicSans_400Regular'` / Medium / SemiBold / Bold to match CRM. Color default `color.text.primary`.

`button.tsx`: height `Math.max(recipes.button.height[size], recipes.button.minTouch)`; contained primary bg `color.primary.main`, label `contrastText`; outlined border `hexAlpha(color.primary.main, 0.48)`; soft bg `hexAlpha(color.primary.main, 0.16)`; disabled opacity `tokens.color.action.disabledOpacity`; Android `android_ripple={{ color: hexAlpha(color.primary.main, 0.16) }}`.

`text-field.tsx`: minHeight 44, radius 8, border `hexAlpha(color.grey[500], 0.2)`, fontSize 16, placeholder `color.text.disabled`, text `color.text.primary`.

`card.tsx`: radius 16, padding 24, background `color.background.paper`; iOS shadow from `tokens.shadow.native.card.ios`; Android `elevation` from tokens.

`alert.tsx`: background `color[severity].lighter` (dark: `darker`), text `darker` (dark: `lighter`), radius 8, padding 16.

`chip.tsx`: background `hexAlpha(color[colorName].main, 0.16)`, text `color[colorName].dark` (dark scheme: `.light`), radius 10, fontWeight 500.

`sheet.tsx`: `Modal` transparent; backdrop press closes; panel radius 16, padding 24, background paper; wrap with safe area.

`index.ts` re-exports all seven.

No hex except those coming from tokens / `hexAlpha`.

- [ ] **Step 3: Typecheck**

Run: `npx @expo/agent-cli typecheck` from `app/`

Expected: exit 0

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add app/src/components/ui app/src/lib/color-alpha.ts
git commit -m "$(cat <<'EOF'
feat: add Expo UI kit from CRM recipes

EOF
)"
```

---

### Task 6: Migrar telas do garçom

**Files:**
- Modify: `app/src/app/login.tsx`
- Modify: `app/src/app/blocked.tsx`
- Modify: `app/src/app/(app)/_layout.tsx`
- Modify: `app/src/app/(app)/index.tsx`
- Modify: `app/src/app/(app)/table/[tableId].tsx`
- Modify: `app/src/app/(app)/pos.tsx`
- Modify: `app/src/app/(app)/alerts.tsx`
- Modify: `app/src/app/(app)/account.tsx`
- Modify: `app/src/components/table-card.tsx`
- Modify: `app/src/components/cash-banner.tsx`
- Modify: `app/src/components/alert-banner.tsx`
- Modify: `app/src/components/menu-list.tsx`
- Modify: `app/src/components/complements-sheet.tsx`
- Modify: `app/src/components/pos-scan-modal.tsx`
- Modify: `app/src/components/error-boundary.tsx`

**Interfaces:**
- Consumes: kit from Task 5 + `useTheme()`
- Produces: waiter screens with CRM primary and semantic status colors

- [ ] **Step 1: Rewrite login with kit**

`login.tsx` keeps the same auth flow. Visual structure:

```tsx
const { color, tokens } = useTheme();
// KeyboardAvoidingView behavior already ios padding / android height
<View style={{ flex: 1, backgroundColor: color.background.default, padding: tokens.spacing.unit * 3 }}>
  <Card>
    <Text variant="h5">{t('login.title')}</Text>
    <TextField value={email} onChangeText={setEmail} placeholder={t('login.email')} autoCapitalize="none" keyboardType="email-address" />
    <TextField value={password} onChangeText={setPassword} placeholder={t('login.password')} secureTextEntry />
    {error ? <Alert severity="error">{error}</Alert> : null}
    <Button label={t('login.submit')} onPress={handleSubmit} loading={submitting} disabled={submitting} />
  </Card>
</View>
```

Remove StyleSheet hex (`#1a56db`, `#f3f4f6`, `#dc2626`).

- [ ] **Step 2: Tab bar + remaining screens**

`(app)/_layout.tsx`:

```ts
tabBarActiveTintColor: tokens.color.primary.main,
tabBarInactiveTintColor: tokens.color.grey[600],
tabBarStyle: { backgroundColor: schemeBackground },
```

Use `useTheme()` inside the layout component.

For each remaining file: replace `Pressable`+hex buttons with `Button`; inputs with `TextField`; cards with `Card`; warnings with `Alert`; status badges with `Chip`. Mapping:

| Old | New |
|-----|-----|
| `#2563eb` / `#1a56db` | `color.primary.main` |
| `#fff` surfaces | `color.background.paper` |
| `#111` / `#111827` text | `color.text.primary` |
| `#6b7280` / `#9ca3af` | `color.text.secondary` / `disabled` |
| table available `#d1fae5`/`#065f46` | `Chip color="success"` |
| occupied `#dbeafe`/`#1e40af` | `Chip color="info"` |
| closing `#fef3c7`/`#92400e` | `Chip color="warning"` |
| alert `#dc2626` / `#fca5a5` | `color.error.main` / `Chip color="error"` |
| cash banner | `Alert severity="warning"` |

`table-card.tsx` status chip:

```tsx
const STATUS_COLOR = { available: 'success', occupied: 'info', closing: 'warning' } as const;
<Chip label={t(statusKey(table.status))} color={STATUS_COLOR[table.status] ?? 'info'} />
```

Keep table press, cache, cash-closed, and order logic unchanged.

- [ ] **Step 3: Grep hex leftovers on waiter surfaces**

```bash
rg -n "#[0-9A-Fa-f]{3,8}" app/src/app/login.tsx app/src/app/blocked.tsx app/src/app/\(app\) app/src/components/table-card.tsx app/src/components/cash-banner.tsx app/src/components/alert-banner.tsx app/src/components/menu-list.tsx app/src/components/complements-sheet.tsx app/src/components/pos-scan-modal.tsx app/src/components/error-boundary.tsx
```

Expected: no `#2563eb`, `#1a56db`, `#d1fae5`, `#dbeafe`, `#fef3c7`. Remaining `#` only if it is inside a comment.

- [ ] **Step 4: Typecheck + lint Expo**

```bash
npx @expo/agent-cli typecheck
npx @expo/agent-cli lint
```

from `app/`. Expected: exit 0

- [ ] **Step 5: Commit** (only if the user asked)

```bash
git add app/src
git commit -m "$(cat <<'EOF'
feat: apply CRM tokens on waiter Expo screens

EOF
)"
```

---

### Task 7: Playbook nas regras

**Files:**
- Modify: `.cursor/rules/ui-parity.mdc`
- Modify: `app/AGENTS.md`
- Modify: `AGENTS.md`

**Interfaces:**
- Consumes: spec §9
- Produces: next agent session can apply Expo UI without this chat

- [ ] **Step 1: Extend `ui-parity.mdc`**

Keep the existing checklist. Append:

```md
## Fonte de tokens (obrigatório)
- Pacote: `@erp/design-tokens` (`packages/design-tokens`).
- Kit app: `app/src/components/ui/`.
- Spec: `docs/superpowers/specs/2026-12-30-design-tokens-crm-expo-design.md` seção 9.

## Playbook Expo Android/iOS
1. Ler este arquivo.
2. Ler tokens + recipes. Proibido cor "parecida".
3. Usar o kit; se faltar controle com recipe, portar; se não houver recipe, não inventar.
4. `npx @expo/agent-cli docs:search` antes de API nativa; install só via agent-cli.
5. `app/` = React Native. Proibido MUI/`sx`.
6. Toque 44. Espaço múltiplo de 8. Card/sheet radius 16. Input/botão radius 8.
7. Light/dark dos tokens. Tab ativa `primary.main`.
8. iOS: shadow* + KeyboardAvoidingView padding. Android: elevation + KeyboardAvoidingView height + android_ripple.
9. Fim da task: tabela de paridade com arquivo:linha; tokens usados; componentes portados; zero hex Tailwind nas telas do garçom.
```

- [ ] **Step 2: `app/AGENTS.md`**

After the Rules heading add:

```md
## UI parity
Antes de qualquer tela em `app/`, ler `.cursor/rules/ui-parity.mdc` e `@erp/design-tokens`. Usar `app/src/components/ui`. CRM é a fonte visual. Playbook Android/iOS: spec `docs/superpowers/specs/2026-12-30-design-tokens-crm-expo-design.md` seção 9.
```

- [ ] **Step 3: Root `AGENTS.md` table**

Add row:

```md
| **ui-parity** (Cursor rule) | `.cursor/rules/ui-parity.mdc` | Qualquer tela/componente em `app/`; tokens em `@erp/design-tokens` |
```

- [ ] **Step 4: Commit** (only if the user asked)

```bash
git add .cursor/rules/ui-parity.mdc app/AGENTS.md AGENTS.md
git commit -m "$(cat <<'EOF'
docs: agent playbook for Expo UI parity

EOF
)"
```

---

### Task 8: Verificação final

**Files:** none new

- [ ] **Step 1: Package + root**

```bash
yarn vitest run packages/design-tokens
./node_modules/.bin/tsc --noEmit
```

Expected: tests PASS, tsc exit 0

- [ ] **Step 2: App**

From `app/`:

```bash
npx @expo/agent-cli typecheck
npx @expo/agent-cli lint
```

Expected: exit 0

- [ ] **Step 3: Visual**

CRM: `yarn dev`, open `/dashboard` — primary still green `#00A76F`, settings presets still switch primary.

App: `npx @expo/agent-cli smoke --ios` and `--android` when a device is bound. Confirm login/tables/tabs use green primary, not `#1a56db`. If no device: record that smoke did not run.

- [ ] **Step 4: Amplify gate**

If root `yarn.lock` changed: `yarn check:amplify`. App lockfile changes do not go through Amplify.

- [ ] **Step 5: Parity checklist**

Fill `.cursor/rules/ui-parity.mdc` table with file:line for CRM package and app. List tokens used and components ported.

---

## Spec coverage

| Spec | Task |
|------|------|
| §6 package + test | 1 |
| §5 aliases | 2 |
| §7 CRM reads package, JSON removed | 3 |
| §8.1 app theme + fonts | 4 |
| §8.2 kit | 5 |
| §8.3 screens | 6 |
| §9 playbook files | 7 |
| §11 acceptance | 8 |
