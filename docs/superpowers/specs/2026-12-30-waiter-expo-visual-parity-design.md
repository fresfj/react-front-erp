# Design: Paridade visual e funcional do App Expo do garçom

**Date:** 2026-12-30
**Status:** Approved
**Repo paths:** `app/`, `@erp/design-tokens`, referência visual `src/theme/` e drawer de conta do CRM
**Approach:** Estender o kit React Native existente (Approach 1). Sem biblioteca de UI nova.

## 1. Context

A fatia de tokens (`docs/superpowers/specs/2026-12-30-design-tokens-crm-expo-design.md`) deixou o App lendo `@erp/design-tokens`, com kit `Button` / `TextField` / `Card` / `Alert` / `Chip` / `Sheet` / `Text`, fontes Public Sans e Barlow, e primary `#00A76F`.

O diagnóstico posterior mostrou o que ainda falha na operação visual:

- Tabs do Expo Router sem `tabBarIcon` viram triângulo no web.
- `TextField` só tem placeholder; sem label, foco, erro ou ícone.
- Splash esconde após fontes; fundo nativo ainda é `#208AEF`; sem logo de marca no fluxo de auth.
- Sucesso de pedido de mesa e de venda PDV ainda é `Alert.alert`.
- Error Boundary existe, mas a tela de erro não é a rota de paridade pedida.
- Account é um card centrado, sem lista, ícones ou toggle de som.
- Animações de rota e microinteração não estão configuradas.
- Smoke iOS/Android continua `device none`.

O App deste repositório é o **app do garçom**. App do cliente, vitrine e print nectar de e-commerce ficam fora. A spec do garçom (`2026-12-30-waiter-expo-app-design.md`) permanece a fonte de fluxo e RBAC.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Produto | App do garçom. Account espelha o drawer do CRM, não o print de cliente. |
| Abordagem | Estender `app/src/components/ui` e tokens. Sem NativeBase, Tamagui, MUI ou `@expo/ui` como kit. |
| Ícones | `@expo/vector-icons` + `MaterialCommunityIcons` como único conjunto. Componente `Icon` com mapa nome→glifo. |
| Foco do input | Borda `text.primary`, igual ao `MuiOutlinedInput` do CRM. Não usar `primary.main` no foco. |
| Label do input | Label persistente acima do campo. Sem clone do notch MUI nesta fatia. |
| Login | Paridade visual + `sendPasswordResetEmail`. Sem Google. Sem cadastro público. |
| Sucesso | Tela cheia substitui `Alert.alert` depois de enviar pedido à cozinha **e** depois de concluir venda PDV. Copy de salão. Sem mudar payload. |
| Account | Cabeçalho + som + idioma + logout. Sem Ajuda, Sobre, endereço, pagamento ou fidelidade. |
| Som | Preferência local no aparelho. Default ligado. Controla vibração do banner in-app. Não altera FCM nem o payload de alerta. |
| Splash | Fundo `#00A76F`, logo, hide só após fontes **e** sessão resolvida (`loading === false`). |
| Animação | Reanimated já instalado. Só `transform` e `opacity`. |
| Bottom sheet | `presentation: 'formSheet'` do Expo Router. Sem lib extra nesta fatia. `@gorhom/bottom-sheet` só se o smoke nativo provar falha de scroll interno. |
| Negócio | Não alterar Firestore, rules, preço, quantidade, caixa, FIFO ou contratos de pedido/venda. |
| Idiomas | `pt` padrão; chaves novas em `pt`, `en`, `es`. |
| Install | Pacote Expo só com `npx @expo/agent-cli install`, depois de `docs:search`. |
| Commit | Só quando o usuário pedir. |

## 3. Goals

1. Tabs com ícone real e cor de marca, sem triângulo.
2. Inputs e botões com estados visuais do CRM, usáveis no PDV, mesa e login.
3. Splash, login, sucesso, erro e Account no mesmo sistema visual do CRM.
4. Transições nativas leves, sem animar layout.
5. Gates verdes; smoke nativo honesto.

## 4. Non-goals

- App do cliente, pedido público, “Acompanhar pedido”
- Login Google no App
- Recriar o outlined/notch do MUI
- Mudar lógica de mesas, PDV, caixa, Auth de claims ou Firestore
- Instalar NativeBase, Tamagui ou MUI no App
- Publicar nas lojas
- Marcar smoke nativo como OK sem device

## 5. Architecture

```
packages/design-tokens     tokens + recipes (fonte)
src/theme/                 CRM MUI (referência visual)
app/src/components/ui/     kit RN + Icon novo
app/src/app/               rotas Expo
```

| Unidade | Faz | Depende de |
|---------|-----|------------|
| `Icon` | Renderiza glifo do mapa | `@expo/vector-icons`, tokens de cor |
| `TextField` | Label, foco, erro, disabled, ícone direito | recipes.input, `Icon` |
| `Button` | Variantes e loading | recipes.button |
| `SoundProvider` | Lê/grava `@waiter:soundEnabled` | AsyncStorage |
| Rotas splash/login/success/error/account | Layout e navegação | kit + sessão |
| Tabs `(app)/_layout` | Ícone + label + badge | `Icon` |

`enterpriseId` continua vindo só da claim. Esta fatia não lê tenant de formulário.

## 6. Data model

Nenhuma coleção Firestore nova.

Preferências locais (sem PII além do que o SO já guarda na sessão):

| Chave | Tipo | Default |
|-------|------|---------|
| `@waiter:language` | `'pt' \| 'en' \| 'es'` | já existe |
| `@waiter:soundEnabled` | `'1' \| '0'` | ligado (`'1'` ou ausente) |

Rota de sucesso (query/params, não persistidos):

```ts
type SuccessKind = 'table-order' | 'pos-sale';

type SuccessParams = {
  kind: SuccessKind;
  tableId?: string; // obrigatório quando kind === 'table-order'
};
```

## 6.1 Bottom sheet (formSheet)

### Problema atual

Os sheets da mesa (`open comanda`, pré-conta) usam `Modal` do React Native com `animationType="slide"`. O painel sobe por cima do fundo escuro; backdrop e subida não sincronizam. O kit `Sheet` tem o mesmo padrão.

### Decisão

Bottom sheet padrão desta fatia: rota do Expo Router com `presentation: 'formSheet'`. API nativa do SDK 58. Sem biblioteca adicional.

Docs: `sheetAllowedDetents` só vale com `formSheet`; valores em `[0, 1]`, ordem crescente; Android aceita no máximo 3 detents. `sheetGrabberVisible` é iOS. `sheetCornerRadius: 16` = `tokens.radius.lg`. `sheetLargestUndimmedDetentIndex: 'none'` mantém backdrop em todos os detents (já é o default).

`presentation` de sheet **não** é suportado no web: no Expo web a rota abre como stack comum. Cada tela de sheet mostra botão/gesto de voltar (`router.back()`).

Não criar rota genérica `modal`. Cada sheet do garçom é uma rota nomeada, irmã de `(app)` no Stack raiz (o navigator de tabs não apresenta `formSheet`):

| Rota | Uso | Detents |
|------|-----|---------|
| `open-comanda` | Abrir comanda (nome/telefone) | `[0.5, 1]`, índice inicial `0` |
| `pre-bill` | Pré-conta e fechamento | `[0.5, 1]`, índice inicial `1` |
| `complements` | Complementos do produto | `'fitToContents'` |
| `table-menu` | Cardápio + carrinho da comanda | `[1]` |

Câmera do PDV (`PosScanModal`) permanece `fullScreenModal`. Não é bottom sheet.

Opções padrão no `_layout` raiz:

```tsx
const FORM_SHEET_OPTIONS = {
  presentation: 'formSheet' as const,
  sheetGrabberVisible: true,
  sheetCornerRadius: 16,
  sheetLargestUndimmedDetentIndex: 'none' as const,
};
```

Estado do rascunho da mesa (carrinho, notas, sessão ativa) vive em memória em `app/src/state/table-draft.ts`, chaveado por `tableId`. As rotas de sheet leem e gravam esse rascunho. Os writes Firestore (`openNewTableSession`, `submitWaiterTableOrder`, `closeTableSession`) permanecem os atuais.

### Exceções (`@gorhom/bottom-sheet`)

Não instalar nesta fatia, salvo se o smoke nativo mostrar falha real em:

- mais de 3 detents (limite Android)
- backdrop customizado (cor/opacidade/blur)
- animação derivada do gesto
- `ScrollView`/`FlatList` interno inutilizável dentro do `formSheet`

Nesse caso a correção vira débito explícito + spec pontual. Gorhom v5, se um dia entrar, usa `backdropComponent` com `animatedIndex` / `animatedPosition` e `useAnimatedStyle`, nunca `useState` para o backdrop.

### Fora de escopo

- `@expo/ui` BottomSheet
- `react-native-expandable-bottom-sheet`
- Instalar Gorhom “por precaução”

## 7. RBAC

Inalterado em relação à spec do garçom.

| Quem | Efeito nesta fatia |
|------|---------------------|
| Quem entra no App | Vê splash, login, tabs, Account, sucesso, erro |
| Sem `pos` | Aba PDV continua oculta; sucesso de PDV inacessível |
| Bloqueado | Continua em `/blocked` |
| `platformAdmin` sem loja | Continua bloqueado |

A tela de sucesso fica dentro do grupo autenticado `(app)`. Sem sessão, o guard atual redireciona ao login.

## 8. Security

Fatia visual + um único Auth extra já usado no CRM: reset de senha.

- Sem secret novo. Sem token em Storage.
- `sendPasswordResetEmail` usa o e-mail digitado no login. UI não confirma se a conta existe: mensagem única de envio, como boa prática. Sem loop de retry em `too-many-requests`.
- Som e idioma ficam em AsyncStorage. Sem token, senha ou PAN.
- Error Boundary e `/error` não renderizam stack.
- `enterpriseId` não entra em query da tela de sucesso.
- Rules, Functions e preço no servidor: sem mudança. Débitos L1 já conhecidos (preço client-trust no PDV/mesa) permanecem débito; esta fatia não os marca OK.

Checklist security-architect desta fatia: persistência Auth inalterada; XSS App N/A; isolamento tenant inalterado; preço no servidor continua FALHA L1 pré-existente, fora de escopo.

## 9. UI / UX

Tokens obrigatórios: `color.*`, `spacing.unit` 8, `radius.md` 8, `radius.lg` 16, `touch.min` 44, tipografia Public Sans / Barlow.

### 9.1 Icon

Arquivo: `app/src/components/ui/Icon.tsx`.

Mapa mínimo (nome estável → MaterialCommunityIcons):

| Nome | Uso |
|------|-----|
| `tables` | Tab Mesas |
| `alerts` | Tab Alertas |
| `pos` | Tab PDV |
| `account` | Tab Conta |
| `settings` | Ícone da linha de preferências, se a linha usar glifo além do switch |
| `sound-on` / `sound-off` | Toggle de som |
| `chevron-right` | Linha de lista |
| `logout` | Sair |
| `eye` / `eye-off` | Senha |
| `check` | Sucesso |
| `alert-circle` | Erro |
| `email` / `lock` | Login, se o layout usar ícone à esquerda |

Tamanho padrão 24. Tab: ativo `primary.main`, inativo `text.secondary`. Área de toque da tab ≥ 44.

`app-tabs.web.tsx` e `SymbolView` do template não entram no fluxo do garçom.

### 9.2 TextField

Props novas: `label`, `error` (string), `disabled`, `rightIcon` + `onRightIconPress`, `helperText` opcional.

Estados:

- default: borda grey 500 a 20% alpha, radius 8, minHeight 44, fonte 16
- focus: borda `text.primary`
- error: borda `error.main` + helper
- disabled: opacidade `action.disabledOpacity`, sem edição

Placeholder pode permanecer como dica, mas o label é obrigatório nas telas desta fatia: login, PDV (busca, nome, telefone), mesa (nome, telefone, observação, busca de cardápio).

### 9.3 Button

Variantes do recipe: `contained` (primário), `outlined`, `text`, `soft`. Cores `primary` \| `inherit` \| `error`.

Loading: `ActivityIndicator` no lugar do texto. Disabled ou loading: sem `onPress`. Toque ≥ 44.

PDV: “Concluir venda” permanece contained, disabled quando `!canCheckout` (carrinho vazio, sem pagamento ou caixa fechado). Sem mudar a função `handleCheckout` além da navegação de sucesso.

### 9.4 Splash e entrada

- `app.json` plugin `expo-splash-screen`: `backgroundColor` `#00A76F`, imagem o logo single do CRM copiado para `app/assets`.
- `_layout` raiz: `preventAutoHideAsync` já existe. O `RootLayout` hoje não lê a sessão, porque `SessionProvider` está dentro do JSX. Um filho sob o provider (por exemplo `SplashGate`) chama `hideAsync` só quando `(fontsLoaded || fontError) && session.loading === false`.
- `index.tsx`: enquanto `loading`, fundo `primary.main` + logo. Sem `ActivityIndicator` solto.
- Login: fundo `background.neutral`, card, logo, labels, “Esqueceu a senha?”, Entrar com loading. Olho na senha.

### 9.5 Sucesso

Rota: `app/src/app/(app)/success.tsx`.

- Ícone `check` em círculo `success`.
- `kind=table-order`: título “Pedido enviado”. Primário volta à mesa (`tableId`). Secundário vai às mesas.
- `kind=pos-sale`: título “Venda concluída”. Primário volta ao PDV. Secundário vai às mesas.
- Animação de entrada: scale 0.9→1 e opacity 0→1.
- Substitui o `Alert.alert` de sucesso. Erros de escrita continuam em `Alert`.

`handleSendKitchen` hoje não mostra sucesso; passa a navegar para a tela de sucesso depois do write ok. Carrinho e notas continuam limpos como hoje.

### 9.6 Error

- Rota `app/src/app/error.tsx` para smoke e deep link de preview.
- Error Boundary usa o mesmo layout: ícone `alert-circle`, título “Ops! Algo deu errado”, subtítulo, botão “Tentar novamente”, link “Voltar ao início”.
- “Voltar ao início”: com sessão → `/(app)`; sem sessão → `/login`.
- Sem stack.

### 9.7 Account

Lista em scroll, fundo `background.neutral` ou `default`.

Cabeçalho: avatar com inicial, `displayName` ou e-mail, e-mail, badge de perfil (`admin` / `gestor` / `operador`), empresa (`enterpriseId` até existir nome da loja no client).

Linhas:

1. Som ativado — ícone sound-on/off, switch, toque ≥ 44. Persistência `@waiter:soundEnabled`.
2. Idioma — chips PT / EN / ES já existentes, restilizados.

Logout: botão `outlined` + `error` no fim. `signOut` Firebase e `router.replace('/login')`.

Sem chevron em linhas que não navegam. Sem Ajuda/Sobre.

### 9.8 Tabs e loaders

`(app)/_layout.tsx`: `tabBarIcon` com `Icon`. Loaders de auth usam `color.primary.main`.

### 9.9 Animações

- Stack raiz: fade entre splash/index, login e `(app)`.
- Push de mesa: `slide_from_right`.
- Success: `fade`.
- Sheets da mesa: `presentation: 'formSheet'` conforme a seção 6.1. Sem reimplementar backdrop em JS.
- Câmera PDV: `fullScreenModal`.
- Reanimated só em `transform` e `opacity`.

## 10. i18n

Chaves novas mínimas (pt / en / es):

- `login.forgotPassword`, `login.resetSent`, `login.resetNeedEmail`
- `success.tableTitle`, `success.tableSubtitle`, `success.posTitle`, `success.posSubtitle`, `success.backTable`, `success.backPos`, `success.backTables`
- `app.error.title` passa a “Ops! Algo deu errado” (e equivalentes)
- `app.error.home`
- `account.soundOn`, `account.soundOff`
- labels de campo: `login.email`, `login.password` já existem; PDV/mesa reutilizam as chaves atuais como label

## 11. Testing

1. Typecheck Expo e lint Expo.
2. `./node_modules/.bin/tsc --noEmit` na raiz se algum arquivo da raiz mudar. Install só em `app/` não exige `yarn check:amplify`, salvo mudança no lockfile da raiz.
3. Vitest da raiz continua verde (tokens / erp-core). Sem teste novo obrigatório de UI nativa.
4. Expo web: prints de splash (ou index de marca), login, mesas, PDV, Account, sucesso, error.
5. `npx @expo/agent-cli smoke --ios` e `--android` se houver device. Sem device: registrar `not-run`. Proibido PASS falso.
6. `npx expo-doctor` em `app/` se o binário existir; falha vira débito, não silêncio.
7. Auditoria `addyosmani/agent-skills`: indisponível neste repo. Checklist local: toque 44, label em input, contraste dos tokens, tab com nome acessível.

## 12. Acceptance criteria

1. Tabs Mesas, Alertas, PDV e Conta mostram ícone MaterialCommunityIcons + label. Zero triângulo no Expo web.
2. Tab ativa `#00A76F`; inativa `text.secondary`; toque ≥ 44.
3. `TextField` tem label, foco `text.primary`, erro com helper, disabled e ícone direito opcional.
4. Login mostra logo, labels, olho na senha, “Esqueceu a senha?” e Entrar com loading. Reset dispara `sendPasswordResetEmail`. Sem Google.
5. PDV e mesa usam `TextField` com label. “Concluir venda” disabled com carrinho vazio.
6. Splash nativo fundo `#00A76F` + logo. Hide só após fontes e auth check.
7. Enviar pedido à cozinha e concluir PDV abrem a tela de sucesso. Writes iguais aos atuais.
8. Error Boundary e `/error` mostram o layout de erro sem stack.
9. Account lista cabeçalho, som persistido, idioma e logout. Som desligado impede vibração do banner.
10. Animações usam só `transform` e `opacity`.
11. i18n `pt`/`en`/`es` nas chaves novas.
12. Typecheck e lint Expo passam. Vitest da raiz passa.
13. Smoke nativo rodou **ou** ficou registrado como não rodado.
14. Nenhuma rule, Function ou contrato de venda/pedido alterado.
15. Abrir comanda, cardápio, complementos e pré-conta abrem como `formSheet` no iOS/Android, radius 16, grabber no iOS, backdrop em todos os detents. No web a mesma rota abre e fecha com voltar.
16. `@gorhom/bottom-sheet` não entra no `package.json` desta fatia, salvo débito de smoke nativo da seção 6.1.

## 13. Implementation notes (for the plan, not code yet)
## CORREÇÃO DE RUMO — Bottom Sheet NÃO deve ser removido

Você removeu a funcionalidade do bottom sheet, mas o pedido era apenas SUBSTITUIR a implementação atual (que sobe cobrindo o fundo escuro com animação ruim) pela nova decisão abaixo. **Restaure a funcionalidade e aplique a nova implementação.**

### O que estava errado (implementação antiga)
- Bottom sheet subia cobrindo o fundo escuro
- Backdrop e animação de subida não sincronizados
- Animação rodando no JS thread (jank)

### Nova decisão (aplicar agora)
Usar `presentation: 'formSheet'` do Expo Router como solução padrão de bottom sheet.
- Sem biblioteca adicional.
- Backdrop e animação de subida sincronizados nativamente.
- Configurar:
  - `sheetAllowedDetents` (ex.: `[0.5, 1]`)
  - `sheetGrabberVisible: true`
  - `sheetCornerRadius: 16` (radius.lg dos tokens)
  - `sheetLargestUndimmedDetentIndex: 'none'` (backdrop em todos os detents)

### Exceções (quando usar @gorhom/bottom-sheet)
Se precisar de:
- Mais de 3 detents (limite do Android)
- Backdrop totalmente customizável (cor/opacidade/blur)
- Animações derivadas do gesto (ex: sombra muda com posição)
- Aninhamento com ScrollView interno

Nesses casos, usar `@gorhom/bottom-sheet` v5 + `backdropComponent` customizado com `animatedIndex`/`animatedPosition` + `useAnimatedStyle` (não `useState`).

### Fora de escopo
- `@expo/ui` BottomSheet (precisa de RNHostView, custo de integração maior)
- `react-native-expandable-bottom-sheet` (focado em padrão preview + expand, não é o caso deste app)

### Ações obrigatórias
1. **Reverter a remoção** do bottom sheet (restaurar a funcionalidade que existia).
2. **Identificar todos os pontos** onde o bottom sheet era usado (mesas, PDV, Account, sheets de confirmação etc.).
3. **Migrar cada ponto** para a nova implementação:
   - Preferência: `presentation: 'formSheet'` via Expo Router.
   - Se algum ponto exigir detents customizados/backdrop customizado, usar `@gorhom/bottom-sheet` v5 conforme exceções acima.
4. **Manter a mesma lógica de negócio** (dados, callbacks, validações). Apenas a camada visual/animação muda.
5. **Não alterar** Firestore, rules, preço, quantidade, caixa, FIFO ou contratos de pedido/venda.
6. **Gates verdes**: vitest, tsc, eslint, expo-doctor devem continuar passando.
7. **Registrar** no retorno:
   - Arquivos alterados (arquivo:linha)
   - Quais pontos migraram para `formSheet` e quais (se algum) para `@gorhom/bottom-sheet`
   - Prints web do bottom sheet funcionando (aberto, fechado, backdrop)
   - Smoke nativo iOS/Android ou registro de `not-run` com motivo

### Critérios de aceite
- [ ] Bottom sheet funcional restaurado em todos os pontos onde existia.
- [ ] Backdrop e animação de subida sincronizados (sem jank).
- [ ] `sheetCornerRadius: 16`, `sheetGrabberVisible: true`, `sheetLargestUndimmedDetentIndex: 'none'`.
- [ ] Nenhuma biblioteca de UI nova instalada além do permitido (`@gorhom/bottom-sheet` só se exceção justificada).
- [ ] Lógica de negócio inalterada.
- [ ] Gates verdes.
- [ ] Evidência visual (prints) anexada.
Ordem sugerida:

1. Install `@expo/vector-icons` + `Icon` + tabs
2. `TextField` + `Button` + telas de formulário
3. SoundProvider + Account
4. Splash + login + reset
5. Success + Error
6. `formSheet` + rascunho da mesa em memória
7. Animações de rota
8. i18n, gates, prints web, smoke nativo ou débito

Não commitar até o usuário pedir. Não fazer deploy de rules.
