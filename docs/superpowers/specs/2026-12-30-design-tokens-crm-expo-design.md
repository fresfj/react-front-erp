# Design: Design tokens CRM → pacote compartilhado + paridade Expo

**Date:** 2026-12-30
**Status:** Approved
**Repo paths:** `packages/design-tokens`, `src/theme/`, `app/`
**Approach:** Pacote puro de tokens e recipes; CRM continua MUI; app ganha kit React Native (Approach 1)

## 1. Context

O CRM Minimals já tem um design system completo em `src/theme/`: cores em `src/theme/core/colors.json`, palette light/dark em `palette.ts`, tipografia Public Sans + Barlow em `typography.ts`, radius 8 em `create-theme.ts`, sombras em `shadows.ts` e `custom-shadows.ts`, e overrides MUI em `src/theme/core/components/*.tsx`.

O app Expo do garçom (`app/`) não lê esse sistema. `app/src/constants/theme.ts` ainda usa a paleta do template Expo. As telas do salão usam hex Tailwind (`#2563eb`, `#1a56db`, `#d1fae5`). A regra `.cursor/rules/ui-parity.mdc` exige que o app reutilize os tokens do CRM.

Não existe `packages/design-tokens`. O caminho citado em conversa `src/layouts/core/css-vars.ts` não existe no repositório. Os arquivos de tema são `.tsx`, não `.jsx`.

`packages/erp-core` já é o padrão de pacote compartilhado: TypeScript puro, alias `@erp/core` no Vite, `tsconfig`, Vitest e Metro. Este desenho replica esse padrão para tokens visuais.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Escopo | Completo: pacote + CRM lê o pacote + app migra hex + recipes e ports RN dos controles que o app usa agora. |
| Controles desta fatia | Botão, input, card, alerta, chip/badge, sheet/modal, tabs e tipografia. Overrides MUI restantes (DataGrid, date picker, stepper, etc.) ficam no CRM e não entram no pacote agora. |
| Abordagem | `packages/design-tokens` sem React, MUI, Expo ou Firebase. CRM permanece MUI. App desenha com React Native. Sem pacote `packages/ui` dual-platform. Sem Style Dictionary. |
| Fonte de verdade | Depois da extração, `packages/design-tokens/tokens.json` é o original. `src/theme/core/colors.json` é removido; imports passam a ler o pacote. |
| Visual do CRM | Dashboard permanece igual: `#00A76F`, grey Minimals, radius 8, Public Sans / Barlow. Diferença visual é regressão. |
| Settings CRM | Presets `cyan`, `purple`, `blue`, `orange`, `red` de `src/theme/with-settings/primary-color.json` entram em `tokens.color.presets`. `primary-color.json` é removido; `update-theme.ts` lê o pacote. Contraste, fonte e RTL continuam no CRM. |
| Tema do app | Light e dark seguem `tokens.color` do CRM, via esquema do sistema. Sem paleta Material You e sem azul de template. |
| Fontes do app | Public Sans no corpo; Barlow em h1–h3. Carga com `expo-font` no `_layout` raiz. Install só com `npx @expo/agent-cli install`. |
| Toque | Mínimo 44×44 no app. Botão medium do CRM (36) sobe para 44 no nativo. |
| Status de mesa | `available` = success, `occupied` = info, `closing` = warning, alerta pendente = error. Chip soft. |
| Amplify | `app/` continua fora do build web. O pacote de tokens entra no bundle Vite via alias, como `@erp/core`. Sem workspace Yarn novo. Mudança de lockfile da raiz exige `yarn check:amplify`. |
| Idiomas | App e CRM permanecem `pt` padrão, com `en` e `es`. Esta fatia não cria copy de produto nova além do necessário para labels já existentes. |
| Playbook do agente | Gravado nesta spec, em `.cursor/rules/ui-parity.mdc` e em um parágrafo de `app/AGENTS.md`. |

## 3. Goals

1. Um único lugar de tokens que CRM e app leem: cores, spacing, radius, tipografia e sombras.
2. CRM passa a importar esses valores sem mudar o visual.
3. App do garçom nas telas atuais usa o mesmo sistema em Android e iOS.
4. Agente de sessões futuras aplica UX/UI no Expo a partir do pacote, sem inventar paleta.

## 4. Non-goals

- Reescrever o CRM em outra lib de UI
- Pacote de componentes compartilhado MUI + React Native
- NativeWind, Tamagui, NativeBase
- Port de DataGrid, date picker, accordion, stepper, pagination
- Kit genérico Minimals no app para controles sem tela
- Mudar fluxo de mesas, caixa, PDV, Auth ou Firestore
- Publicar o app nas lojas
- Extração de `src/theme/core/components` inteiro para o pacote

## 5. Architecture

```
minimals/
  packages/design-tokens/     tokens.json + recipes + index.ts tipado
  src/theme/                  MUI; valores vêm do pacote
  app/                        kit RN em app/src/components/ui/; telas consomem o kit
```

| Unidade | Faz | Depende de |
|---------|-----|------------|
| `packages/design-tokens` | Valores canônicos e recipes desta fatia | nada de plataforma |
| `src/theme/*` | Monta o tema MUI (channels, rem, breakpoints, settings) | `@erp/design-tokens` |
| `app/src/constants/theme.ts` + `useTheme` | Resolve light/dark para StyleSheet | `@erp/design-tokens` |
| `app/src/components/ui/*` | Controles nativos com recipes | tokens + React Native |
| Telas `app/src/app/**` e componentes de domínio | Layout e fluxo; sem hex solto | kit UI |

Alias `@erp/design-tokens`:

- `tsconfig.json` (raiz)
- `vite.config.ts`
- `vitest.config.ts` + include `packages/design-tokens/**/*.test.ts`
- `app/tsconfig.json`
- `app/metro.config.js` (`watchFolders` + `extraNodeModules`)

`tsc --noEmit` da raiz inclui `packages/design-tokens`. `app/` continua excluído do tsc da raiz.

## 6. `packages/design-tokens`

```
packages/design-tokens/
  package.json          name: @erp/design-tokens
  tokens.json
  src/index.ts          export tipado
  src/recipes.ts
  src/index.test.ts     trava hex e medidas-chave
```

`package.json` segue `packages/erp-core`: `private`, `type: module`, `main` e `types` apontando para `src/index.ts`.

### 6.1 `tokens.json`

Origem: `src/theme/core/colors.json`, `palette.ts`, `typography.ts`, `create-theme.ts`, `shadows.ts`, `custom-shadows.ts`, `primary-color.json`.

| Grupo | Conteúdo |
|-------|----------|
| `color.primary` … `color.error` | `lighter`, `light`, `main`, `dark`, `darker`, `contrastText` |
| `color.grey` | `50`–`900` |
| `color.common` | `black` `#000000`, `white` `#FFFFFF` |
| `color.text.light` | primary grey 800, secondary grey 600, disabled grey 500 |
| `color.text.dark` | primary `#FFFFFF`, secondary grey 500, disabled grey 600 |
| `color.background.light` | paper/default `#FFFFFF`, neutral grey 200 |
| `color.background.dark` | paper grey 800, default grey 900, neutral `#28323D` |
| `color.action` | hover 0.08, selected 0.16, focus 0.24, disabledOpacity 0.48; active light grey 600 / dark grey 500 |
| `color.presets` | cyan, purple, blue, orange, red (mesmos hex de `primary-color.json`) |
| `color.primary` default | `main` `#00A76F` |
| `spacing.unit` | `8` |
| `radius.sm` | `6` |
| `radius.md` | `8` (input, botão, alert) |
| `radius.lg` | `16` (card, dialog/sheet) |
| `radius.chip` | `10` (MUI chip medium = `borderRadius * 1.25`) |
| `typography.fontFamily` | Public Sans |
| `typography.fontSecondaryFamily` | Barlow |
| `typography` pesos | 300 / 400 / 500 / 600 / 700; h1–h2 peso 800 |
| `typography` escala px | h1 40, h2 32, h3 24, h4 20, h5 18, h6 17, subtitle1 16, subtitle2 14, body1 16, body2 14, caption 12, overline 12, button 14 |
| `shadow.custom` | z1–z24, card, dialog, dropdown, e sombras coloridas primary…error, com alpha já resolvido em rgba a partir de grey 500 / black |
| `touch.min` | `44` |

Valores canônicos de cor (iguais a `colors.json` hoje):

- primary: `#C8FAD6` `#5BE49B` `#00A76F` `#007867` `#004B50`
- secondary: `#EFD6FF` `#C684FF` `#8E33FF` `#5119B7` `#27097A`
- info: `#CAFDF5` `#61F3F3` `#00B8D9` `#006C9C` `#003768`
- success: `#D3FCD2` `#77ED8B` `#22C55E` `#118D57` `#065E49`
- warning: `#FFF5CC` `#FFD666` `#FFAB00` `#B76E00` `#7A4100`
- error: `#FFE9D5` `#FFAC82` `#FF5630` `#B71D18` `#7A0916`
- grey: `#FCFDFD` `#F9FAFB` `#F4F6F8` `#DFE3E8` `#C4CDD5` `#919EAB` `#637381` `#454F5B` `#1C252E` `#141A21`

Sombras MUI 1–24 continuam geradas no CRM (`shadows.ts`), porque dependem de channel RGB do tema. O app usa `shadow.custom` (card, dialog, z-levels).

O CRM continua gerando `*Channel` MUI a partir dos hex do pacote (`createPaletteChannel`). O JSON não guarda channels.

`src/index.ts` exporta `tokens`, tipos e `recipes`. Teste trava no mínimo: `primary.main === '#00A76F'`, `radius.md === 8`, `radius.lg === 16`, `spacing.unit === 8`, `touch.min === 44`, `button.height.large === 48`.

### 6.2 Recipes (`src/recipes.ts`)

Extraídos de `src/theme/core/components` e `create-theme.ts`:

**button** (`button.tsx`): alturas 30 / 36 / 48 (small / medium / large); padding horizontal contained 8 / 12 / 16; text 4 / 8 / 10; peso 700; radius `md`; variantes `contained`, `outlined`, `text`, `soft`. Soft: fundo main a 16% alpha, texto `dark` no light e `light` no dark. No app, altura mínima efetiva é `max(recipe, touch.min)`.

**input** (`textfield.tsx`): radius `md`; borda grey 500 a 20% alpha; foco `text.primary`; placeholder `text.disabled`; fonte 16 no mobile.

**card** (`card.tsx`): radius `lg`; padding 24; sombra `custom.card`.

**alert** (`alert.tsx`): variante standard — fundo `lighter`, texto `darker` (inverte no dark); radius `md`; título peso 600.

**chip** (`chip.tsx`): variante soft, fundo main a 16% alpha; label peso 500; radius `chip` no medium.

**sheet** (`dialog.tsx`): radius `lg`; padding 24; sombra `custom.dialog`. No app vira `Modal` + safe area, não um Dialog MUI.

**tabs** (`tabs.tsx`): indicador `currentColor`; tab min 48 no CRM; label inativa `text.secondary` peso 500; ativa `text.primary` peso 600. No app o navigator continua Expo Router; só as cores e o tipo vêm do recipe. Altura de toque da tab ≥ 44.

## 7. CRM lê o pacote

Arquivos que passam a importar `@erp/design-tokens`:

- `src/theme/core/palette.ts` — hex de `tokens.color`, depois `createPaletteChannel`
- `src/theme/core/typography.ts` — famílias, pesos e px do pacote; `pxToRem` e `responsiveFontSizes` ficam no CRM
- `src/theme/create-theme.ts` — `shape.borderRadius` = `tokens.radius.md`
- `src/theme/core/custom-shadows.ts` — recipes de sombra; channels gerados no CRM
- `src/theme/with-settings/update-theme.ts` — presets de `tokens.color.presets`
- `src/components/settings/drawer/settings-drawer.tsx` — deixa de importar `colors.json` e `primary-color.json`
- `src/sections/home/home-highlight-features.tsx` — mesmo ajuste, para o JSON removido não deixar import órfão (a pasta `home` está excluída do tsc da raiz, mas o arquivo permanece no repo)

`src/theme/core/colors.json` e `src/theme/with-settings/primary-color.json` são removidos. Os imports atuais passam a ler `tokens.color` do pacote. Nenhum hex de marca vive só em `src/theme` depois desta fatia.

Não muda nesta fatia:

- Overrides `src/theme/core/components/*.tsx`
- Settings de contraste, família de fonte e RTL
- Rotas e telas `/dashboard/*`

## 8. App Expo: tema, kit e telas

### 8.1 Tema

- `app/src/constants/theme.ts` mapeia `tokens.color` light/dark. A paleta do template Expo sai.
- `app/src/hooks/use-theme.ts` resolve o esquema do sistema e devolve o mapa de tokens daquele modo.
- `_layout` raiz carrega Public Sans e Barlow com `expo-font` e segura o splash até as fontes resolverem. Fallback de sistema só se o load falhar.
- Metro observa `packages/design-tokens`.

Public Sans e Barlow entram no app com `npx @expo/agent-cli install @expo-google-fonts/public-sans @expo-google-fonts/barlow`, depois de `npx @expo/agent-cli docs:search` confirmar a API de fonte deste SDK. `expo-font` já está no `app/package.json`.

### 8.2 Kit `app/src/components/ui/`

| Arquivo | Recipe | Android / iOS |
|---------|--------|----------------|
| `button.tsx` | button | min 44; pressed = `action`; Android pode usar `android_ripple` com primary em alpha |
| `text-field.tsx` | input | fonte 16; teclado nativo |
| `card.tsx` | card | iOS `shadow*`; Android `elevation` |
| `alert.tsx` | alert | — |
| `chip.tsx` | chip | badge de status |
| `sheet.tsx` | sheet | `Modal` + safe area |
| `text.tsx` | typography | variantes h4–h6, subtitle1/2, body1/2, caption, button |
| tabs | tabs | cores no `_layout` de tabs; navigator = Expo Router |

Sem hex novo. Disabled usa `action.disabled` / `disabledOpacity`.

### 8.3 Telas e componentes que migram

- `app/src/app/login.tsx`, `blocked.tsx`
- `app/src/app/(app)/index.tsx`, `table/[tableId].tsx`, `pos.tsx`, `alerts.tsx`, `account.tsx`
- `app/src/app/(app)/_layout.tsx` — tab ativa `primary.main` (sai `#1a56db`)
- `table-card.tsx`, `cash-banner.tsx`, `alert-banner.tsx`, `menu-list.tsx`, `complements-sheet.tsx`, `pos-scan-modal.tsx`, `error-boundary.tsx`

Arquivos do template (`home.tsx`, `explore.tsx`, `themed-*`, `app-tabs*`) fora do fluxo do garçom: se ainda forem alcançáveis por rota, passam a ler tokens; se não forem, não ganham tela nova.

Login: `KeyboardAvoidingView` com `padding` no iOS e `height` no Android. Safe area via `react-native-safe-area-context` já presente no app.

## 9. Playbook do agente (UX/UI no Expo, Android e iOS)

O CRM é a fonte. O pacote é o contrato. O app só aplica. O agente não inventa visual.

### 9.1 Antes de qualquer tela ou componente em `app/`

1. Ler `.cursor/rules/ui-parity.mdc`.
2. Ler `@erp/design-tokens` (`tokens` + `recipes`). Proibido escolher cor “parecida”.
3. Se o controle existir em `app/src/components/ui/`, usar o kit. Se não existir e houver recipe, portar com o mesmo nome visual. Se não houver recipe nesta fatia, não inventar controle Minimals novo sem spec.
4. Docs Expo: `npx @expo/agent-cli docs:search` antes de API nativa (fonte, sombra, teclado, safe area). Install nativo só com `npx @expo/agent-cli install`.
5. Arquivo em `app/` = React Native. Proibido MUI, `sx` e `theme.palette` do web.

### 9.2 O que aplicar em cada tela

- Cor, espaço, radius, tipo e sombra só de tokens. Hex solto = falha.
- Light e dark: `useTheme()` + mapa light/dark. Tab bar e fundo seguem o CRM.
- Tipografia: Public Sans no corpo; Barlow em h1–h3. Tamanhos dos tokens, em px.
- Toque mínimo 44×44.
- Espaçamento em múltiplos de `spacing.unit` (8).
- Card e sheet: radius 16. Input e botão: radius 8.
- Status de mesa: success / info / warning / error conforme a seção 2.
- i18n `pt` padrão. Erro na UI sem stack.

### 9.3 O que diverge entre Android e iOS

Não diverge: cor, tipo, radius, hierarquia, copy, fluxo.

| Tema | iOS | Android |
|------|-----|---------|
| Sombra de card | `shadowColor` / `Offset` / `Opacity` / `Radius` a partir do recipe `card` | `elevation` equivalente |
| Fonte | arquivos no splash; fallback sistema só se o load falhar | igual |
| Teclado login/input | `KeyboardAvoidingView` `padding` | `height` |
| Safe area | notch e home indicator | status bar e gesture bar |
| Press | opacity / `action` | `android_ripple` com primary em alpha; pressed respeita o token |
| Tab bar | inset inferior iOS | inset Android; ativa `primary.main` |

Proibido: paleta Material You dinâmica, cor de sistema Android como marca, SF Symbols como identidade, NativeWind/Tamagui sem spec nova.

### 9.4 Entrega obrigatória no fim da task de UI do app

Preencher a tabela de `.cursor/rules/ui-parity.mdc` com arquivo:linha do CRM, do pacote e do app. Listar tokens usados e componentes portados. Hex hardcoded restante nas telas do garçom: zero. Rodar typecheck e lint Expo. Smoke Android e iOS quando houver device; senão declarar o que não rodou.

### 9.5 Onde o playbook fica gravado na implementação

- Esta spec
- Extensão de `.cursor/rules/ui-parity.mdc` com as seções 9.1–9.4
- Parágrafo em `app/AGENTS.md` apontando para tokens, kit e playbook
- Linha na tabela de skills/regras de `AGENTS.md` da raiz

## 10. Security

Esta fatia é visual. Não altera Auth, tenant, Firestore, preço ou caixa.

- Sem secret novo. Fontes públicas. Sem `VITE_*` / `EXPO_PUBLIC_*` extra.
- Sem HTML dinâmico.
- Sem log de PII.
- Pacote sem I/O.

Checklist security-architect: N/A para preço no servidor, rules e SecureStore. Segredos fora do git permanece OK se nenhum `.env` ou keystore entrar no diff.

## 11. Acceptance criteria

1. `packages/design-tokens` existe com `tokens.json`, `src/index.ts`, `src/recipes.ts` e teste que trava os valores da seção 6.1.
2. CRM importa o pacote. `primary.main` continua `#00A76F`. Radius de tema continua 8. Fontes continuam Public Sans / Barlow.
3. Settings de cor primária continuam funcionando com os presets do pacote.
4. App resolve `@erp/design-tokens` no Metro e no `tsconfig`.
5. Kit UI cobre button, text-field, card, alert, chip, sheet e text.
6. Telas e componentes da seção 8.3 não usam `#2563eb`, `#1a56db` nem hex Tailwind de status.
7. Tab bar ativa usa `primary.main`.
8. Botões e tabs do app respeitam toque 44.
9. Light e dark do app usam os mapas do CRM.
10. Playbook gravado nos três lugares da seção 9.5.
11. `yarn vitest run packages/design-tokens` passa. `./node_modules/.bin/tsc --noEmit` na raiz passa. ESLint `--max-warnings=0` nos `.ts`/`.tsx` alterados do CRM e do pacote. No app: `npx @expo/agent-cli typecheck` e lint.
12. Verificação visual: dashboard CRM sem mudança aparente; app Android e iOS com primary Minimals nas telas do garçom.

## 12. Implementation notes

Ordem sugerida para o plano (não executar antes da spec aprovada):

1. Pacote + teste dos tokens
2. Alias Vite / tsconfig / Vitest / Metro
3. CRM lê o pacote
4. Tema e fontes do app
5. Kit UI
6. Migração das telas
7. Playbook nas regras
8. Verificação

Não commitar até o usuário pedir. Não fazer deploy de rules. Não alterar `amplify.yml` salvo se o lockfile da raiz mudar; nesse caso `yarn check:amplify`.
