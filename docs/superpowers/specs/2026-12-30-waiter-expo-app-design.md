# Design: App Expo do Garçom (Mesas, Alertas e PDV)

**Date:** 2026-12-30
**Status:** Approved
**Repo paths:** `app/` (Expo), `packages/erp-core` (regras compartilhadas)
**Approach:** App Expo nativo + pacote compartilhado no mesmo repositório (Approach 1 + 2)

## 1. Context

O ERP web já opera o salão em `/dashboard/pos/tables`: mesas, comandas individuais, pedido do garçom direto na cozinha (`onlineOrders` com `deliveryType: 'table'` e `fulfillmentStatus: 'preparing'`), fechamento com pagamento e taxa de 10%, e alertas do cliente (`waiter_call`, `bill_payment_table`, `bill_payment_online`) com FCM web e vibração no navegador.

O PDV web em `/dashboard/pos` já vende no canal `pos`, com leitura de código de barras e regra de caixa aberto.

Não existe aplicativo nativo. O garçom precisa de um app na palma da mão, exclusivo do salão da loja, reusando Firebase Auth, Firestore e as Cloud Functions atuais.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Pasta | Nova pasta `app/` neste repositório Minimals. O projeto Expo vive em `app/`. |
| Abordagem | UI nativa Expo. Regras de domínio em `packages/erp-core`, usadas pelo app e pelo ERP web. |
| Quem entra | Permissão `tables`. `admin` e `gestor` entram porque `getEffectivePermissions` já libera todas as chaves. Operador sem `tables` vê tela de bloqueio. |
| PDV no app | Aba **PDV** só com permissão `pos` (ou `admin`/`gestor`). FIFO igual ao PDV web: leitura de `batches` (`batches_read` ou `admin`/`gestor`) e escrita de lote via `pos`. |
| Fechar comanda | Igual ao ERP web: forma de pagamento (`cash`, `pix`, `credit_card`, `debit_card`) + taxa de 10% opcional. Grava `sales` com `channel: 'table'`. |
| Alertas | Os 3 tipos. Push nativo + vibração com app aberto, em segundo plano ou tela bloqueada. |
| Caixa fechado | Bloqueia lançar pedido, fechar comanda e concluir PDV. Abrir caixa continua no ERP web (`/dashboard/cash`). |
| Aparelhos | Android e iPhone. |
| Offline v1 | Cache de leitura de mesas, comandas e cardápio. Gravação só com rede. |
| Lojas públicas | Publicação na App Store e no Google Play fica fora desta fatia. Builds EAS internos (development / preview / production). |
| Conta EAS | `eas login` / `eas init` na implementação, conta Expo `fresfj@gmail.com`. |
| Amplify | O SPA Vite continua o único artefato de deploy web. `app/` não entra no build Amplify. `packages/erp-core` entra no bundle web via alias, sem transformar a raiz em workspace Yarn do Expo. |
| Idiomas | Padrão `pt`. App e chaves novas em `pt`, `en`, `es`. |

## 3. Goals

1. Garçom da loja entra no app com o mesmo login Firebase do ERP.
2. Abre e fecha comandas das mesas, envia pedido para a cozinha e acompanha o cardápio da loja.
3. Recebe chamado, pedido de conta e pagamento online da mesa, com vibração e notificação nativa.
4. Quem tiver `pos` vende produto avulso no PDV simples, inclusive lendo código de barras.
5. Web e app usam as mesmas regras de permissão, caixa aberto, totais da comanda e texto de alerta.

## 4. Non-goals

- App do cliente, vitrine pública ou cardápio QR no Expo
- KDS / TV de cozinha no celular
- Cadastro de mesas, QR Code, bloquear/liberar mesas ou cardápio
- Abrir ou fechar caixa no app
- Impressão térmica no celular (pré-conta no app é só resumo na tela; impressão continua no ERP web)
- Fila offline de pedidos e vendas
- Extração de todo o ERP para `erp-core` (só o contrato que app e mesas/alertas/PDV do garçom compartilham)
- Publicação nas lojas
- Novo papel `garcom` no RBAC

## 5. Architecture

```
minimals/
  packages/erp-core/     tipos + funções puras (sem Firebase, sem UI)
  app/                   Expo Router (Android + iOS)
  src/                   ERP Vite atual; passa a importar erp-core nos pontos compartilhados
  functions/table-alerts.js  FCM web + nativo
```

| Unidade | Faz | Depende de |
|---------|-----|------------|
| `packages/erp-core` | Permissões do app, caixa aberto, totais da comanda, payload de pedido de mesa, textos de alerta, padrão de vibração | nada de plataforma |
| `app/` | Login, mesas, comandas, alertas, PDV, push nativo | Firebase JS, `erp-core`, câmera Expo |
| ERP web | Continua dono das telas Minimals; helpers de alerta/permissão passam a vir de `erp-core` | `erp-core`, Firestore atual |
| `functions/table-alerts.js` | Envia o mesmo alerta para tokens web e nativos | `members.fcmTokens` |

Runtime:

- Projeto Firebase `checkout-shop-b5bb3`.
- Tenant: claims `enterpriseId` + `role`. `platformAdmin` sem `enterpriseId` de loja não opera o salão neste app.
- Coleções: `enterprises/{enterpriseId}/products`, `tables`, `tableSessions`, `onlineOrders`, `cashSessions`, `sales`, `members`, `complementGroups`.
- Pedido do garçom: mesmo contrato de `submitWaiterTableOrder` — `onlineOrders` com `orderSource: 'waiter'`, `requestedByType: 'waiter'`, `status: 'accepted'`, `fulfillmentStatus: 'preparing'`. Kanban e KDS atuais recebem sem fluxo novo.
- Fechar comanda: mesmo contrato de `closeTableSession` — venda `channel: 'table'`, `cashSessionId` da sessão aberta, CMV, encerra pedidos no Kanban, libera a mesa só quando não restar comanda aberta.
- PDV: mesmo contrato de `createSale` com `channel: 'pos'`, baixa FIFO, `cashSessionId`.
- NFC-e: após venda de mesa ou PDV, o app chama o mesmo `enqueueNfceAfterSale` já usado no web, se a loja tiver NFC-e ligada.
- Segredos: `EXPO_PUBLIC_FIREBASE_*` no app / EAS Secrets. Nada hardcoded. Arquivos `google-services.json` e `GoogleService-Info.plist` ficam fora do git.
- Apps nativos Firebase: criar app iOS e app Android no mesmo projeto Firebase para FCM. O `appId` web atual permanece no ERP.

Workspaces / install:

- `app/package.json` próprio. Install e scripts Expo rodam em `app/`.
- Raiz continua `@minimal-kit/vite-ts` com Yarn. Alias Vite `@erp/core` → `packages/erp-core`.
- Metro do Expo observa `packages/erp-core`.
- Mudança de lockfile da raiz ou de `amplify.yml` exige `yarn check:amplify`. O install Amplify não deve passar a instalar o Expo.

## 6. `packages/erp-core`

Pacote TypeScript sem dependência de `firebase`, React, MUI ou Expo.

Exporta no mínimo:

```ts
export type MemberPermissionKey =
  | 'pos' | 'tables' | 'customers' | 'cash_close' | 'batches_read'
  | 'products' | 'suppliers' | 'processing' | 'batches_write' | 'dre';

export type TenantRole = 'admin' | 'gestor' | 'operador';

export function getEffectivePermissions(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): Set<MemberPermissionKey>;

export function canAccessWaiterApp(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): boolean; // admin/gestor ou tables

export function canAccessWaiterPos(
  role?: TenantRole | string | null,
  customPermissions?: string[] | null
): boolean; // admin/gestor ou pos

export function hasOpenCashSession(
  sessions: Array<{ status?: string }>
): boolean;

export function roundMoney(n: number): number;

export function computeTableSessionTotals(input: {
  orderTotals: number[];
  includeServiceFee: boolean;
}): { subtotal: number; serviceFeePercent: number; serviceFeeAmount: number; total: number };

export const STAFF_ALERT_VIBRATE_PATTERN: number[]; // [220, 80, 220, 80, 420]

export function formatStaffTableAlertCopy(alert: {
  type?: string;
  tableNumber?: string;
  tableArea?: string;
  waiterName?: string;
  customerName?: string;
}): { title: string; body: string };
```

O ERP web atualiza:

- `src/api/firestore/members.ts` — `getEffectivePermissions` reexporta `erp-core`
- `src/lib/table-alert/staff-table-alert.ts` — `formatStaffTableAlertCopy` e `STAFF_ALERT_VIBRATE_PATTERN` reexportam `erp-core`

Tipos `DiningTable`, `TablePendingAlert` e `TableSession` passam a viver em `erp-core` e são reexportados por `src/api/firestore/tables.ts`, para o web não quebrar imports.

Funções de gravação Firestore **não** entram no pacote nesta fatia. Web permanece em `src/api/firestore/*`. App implementa `app/src/api/*` com o mesmo contrato de campos em inglês.

## 7. Data model

Nenhuma coleção nova.

### 7.1 Já existentes (contrato obrigatório)

`DiningTable`, `TablePendingAlert`, `TableSession` — mesmos campos de `src/api/firestore/tables.ts`.

Pedido de mesa (`onlineOrders`):

- `code`, `status: 'accepted'`, `fulfillmentStatus: 'preparing'`
- `deliveryType: 'table'`, `orderSource: 'waiter'`, `requestedByType: 'waiter'`
- `tableId`, `tableNumber`, `tableSessionId`, `waiterUid`, `waiterName`
- `items[]` (`productId`, `productName`, `productSku`, `unit`, `qty`, `unitPrice`, `lineTotal`, complementos no mesmo formato `OnlineOrderItem` do web)
- `subtotal`, `total`, `notes?`, `customerName`, `customerPhone`, timestamps ISO
- Create precisa passar `erpIsValidWaiterTableOrder`: `orderSource == 'waiter'`, `deliveryType == 'table'`, 1–100 itens, `subtotal`/`total` numéricos ≥ 0, `customerName` ≤ 120, `notes` ≤ 500.

Venda de mesa (`sales`): `channel: 'table'`, `tableId`, `tableNumber`, `tableSessionId`, `cashSessionId`, `deliveryFee` = taxa de serviço, `payments: [{ method, amount }]`.

Venda PDV (`sales`): `channel: 'pos'`, `cashSessionId`, itens com lote FIFO como o web.

### 7.2 Token de push

Continua `enterprises/{enterpriseId}/members/{uid}.fcmTokens: string[]`.

O app grava o token FCM nativo (`expo-notifications` + credenciais FCM/APNs) no mesmo array, com `arrayUnion`, e `fcmUpdatedAt`. Tokens web e nativos convivem. A Function já percorre esse array.

`table-alerts.js` ganha blocos `android` e `apns` no multicast: prioridade alta, som padrão, e o `data` atual (`alertId`, `tableId`, `tableNumber`, `type`). O campo `url` web permanece para o ERP. O app nativo abre a mesa por `tableId`.

## 8. RBAC

| Quem | App |
|------|-----|
| `admin` / `gestor` da loja | Entra. Vê Mesas, Alertas e PDV. |
| `operador` com `tables` | Entra. Mesas e Alertas. PDV só se também tiver `pos` e `batches_read`. |
| `operador` sem `tables` | Login Firebase ok, tela de bloqueio, sem dados do salão. |
| Sem `enterpriseId` | Tela de bloqueio. |
| `platformAdmin` sem tenant de loja | Tela de bloqueio. |

O cliente nunca inventa `role: 'admin'` quando a claim falta.

## 9. Security rules

`firestore.rules` desta fatia:

- Sem coleção nova.
- Leitura/escrita de `tables`, `tableSessions`, `onlineOrders`, `sales`, `products`, `complementGroups`, `cashSessions`, `batches` e `stockMovements` permanece nas regras atuais (`sameEnterprise` + `hasPerm`). Pedido de mesa só cria `onlineOrders` se `erpIsValidWaiterTableOrder` passar.
- `members/{uid}`: o próprio uid já pode `write`. O app só faz merge de `fcmTokens` e `fcmUpdatedAt` no próprio documento.

Se o smoke mostrar `permission-denied` no token nativo, a correção é pontual nessa regra de `members`, sem abrir escrita cruzada.

Cloud Functions privilegiadas atuais permanecem. Esta fatia altera só o envio FCM em `functions/table-alerts.js` (payload nativo). Deploy de functions só quando essa alteração existir.

## 10. UI / UX

Tema: usabilidade de salão, alvos grandes, português padrão. Visual sóbrio de operação, sem sidebar do ERP.

### 10.1 Login

E-mail e senha Firebase. Erro traduzido. Sem cadastro público.

### 10.2 Shell autenticado

Abas:

1. **Mesas**
2. **Alertas** (badge com quantidade de `pendingAlert`)
3. **PDV** — renderizada só se `canAccessWaiterPos`
4. **Conta** — nome, loja, idioma, logout (`signOut` Firebase)

Caixa fechado: faixa fixa no topo de Mesas e PDV. Ações de gravar ficam desabilitadas.

### 10.3 Mesas

Grade por `area`. Card: número, status (`available` / `occupied` / `closing`), quantidade de comandas abertas, destaque se houver `pendingAlert`.

Toque abre a mesa.

### 10.4 Mesa

- Lista de comandas abertas (N na mesma mesa).
- **Abrir comanda:** nome obrigatório, telefone opcional. Chama a mesma regra de `openNewTableSession`.
- Cardápio: produtos ativos, preço vigente (`getEffectiveProductPrice` equivalente), busca, foto.
- Complementos: se o produto tiver grupos, abre seleção antes de ir ao carrinho, no mesmo contrato do drawer web.
- Carrinho da comanda: quantidade, observação do pedido, **Enviar para cozinha**.
- **Pré-conta:** resumo na tela (itens, subtotal, taxa 10% opcional, total).
- **Fechar comanda:** pagamento + toggle 10%. Confirmação antes de gravar.
- **Atendi:** remove `pendingAlert` da mesa (`dismissTablePendingAlert`).

Pedido vazio não envia. Sem rede na gravação: toast e nada é persistido.

### 10.5 Alertas

Lista mesas com `pendingAlert`. Tipos e textos vêm de `formatStaffTableAlertCopy`. Toque abre a mesa. Atendi limpa o alerta.

Foreground: vibração + banner. Background / bloqueado: notificação do sistema. Toque na notificação abre a mesa pelo `tableId`.

Permissão de notificação pedida após o login. Recusa: app segue; alertas ainda aparecem na aba via listener Firestore enquanto o app estiver aberto.

### 10.6 PDV

Só com `pos`. Fluxo curto: buscar ou ler código → carrinho → pagamento (`cash`, `pix`, `credit_card`, `debit_card`) → concluir. Cliente opcional (nome/telefone), sem entrega e sem fiado nesta fatia.

Leitura: câmera (`expo-camera` / barcode). Código desconhecido: toast e a câmera segue. Mesmo código só soma de novo depois de sumir da lente ou 1500 ms.

Caixa fechado impede concluir.

## 11. Data flow

1. Login → ID token → claims → lê `members/{uid}` → `getEffectivePermissions`.
2. `canAccessWaiterApp` falso → bloqueio.
3. Assina `tables` (ativas) e `tableSessions` com `status == 'open'`.
4. Cardápio: lista produtos ativos; cache local de leitura por `enterpriseId`.
5. Enviar pedido: `hasOpenCashSession` → batch sessão/pedido/mesa.
6. Fechar: `hasOpenCashSession` → venda + sessão `closed` + Kanban `delivered` + mesa.
7. PDV: `hasOpenCashSession` → `createSale` `channel: 'pos'`.
8. Push: após login, registra token nativo no próprio `members/{uid}`.
9. Logout: `signOut`, limpa listeners, volta ao login.

Listeners Firestore cobrem alerta com app aberto, mesmo sem push.

## 12. Error handling

Toasts em português (e `en`/`es` conforme idioma):

| Caso | Comportamento |
|------|----------------|
| Caixa fechado | Mensagem: abrir o caixa no ERP. Sem gravar. |
| Sem `tables` | Tela de bloqueio. |
| Sem rede na escrita | Toast. Cache de leitura permanece. |
| Pedido vazio / comanda sem nome | Validação local. |
| Firebase | Mensagem equivalente a `getFirebaseErrorMessage`. |
| Push recusado | App usável. |
| Código de barras desconhecido | Toast com o código. |
| NFC-e falha após venda | Venda permanece; mesmo comportamento do web. |

## 13. i18n

Arquivos em `app/src/locales/{pt,en,es}.json` (ou estrutura Expo equivalente).

Chaves novas cobrem login, abas, mesas, comanda, alertas, PDV, bloqueios e erros. Padrão `pt`.

Textos de push continuam em português na Function nesta fatia, iguais ao ERP atual (`Mesa XX está chamando o garçom`, etc.).

## 14. Testing

1. Unitários `packages/erp-core`: permissões do app, `hasOpenCashSession`, totais com/sem 10%, textos dos 3 alertas, padrão de vibração.
2. Testes existentes do web de `staff-table-alert` continuam passando após o reexport.
3. Typecheck: `packages/erp-core`, `app/`, e `tsc --noEmit` na raiz após os reexports web.
4. ESLint zero warnings nos `.ts`/`.tsx` web alterados.
5. Smoke manual: login garçom, outra loja isolada, abrir comanda, enviar cozinha (Kanban web), 3 alertas, fechar comanda com caixa aberto, bloqueio com caixa fechado, PDV com código, operador sem `tables`.
6. **mobile-agent-testers** depois do build instalável: briefs de login, mesas, comanda, alerta, fechamento e PDV. Achados não bloqueiam CI sozinhos. Bug confirmado vira correção.

## 15. EAS

`app/eas.json`:

- `development` — development client
- `preview` — build interno Android + iOS
- `production` — artefato de loja, sem submit nesta fatia

`app/app.json` (ou `app.config.ts`): nome do app do garçom, bundle id / application id únicos, permissões de câmera, notificações e vibração.

Implementação: `npx create-expo-app` dentro de `app/` (template com TypeScript e Expo Router), depois `eas-cli login` e `eas init` na conta já decidida.

## 16. Acceptance criteria

1. Pasta `app/` existe neste repo e sobe no Expo (Android e iOS).
2. `packages/erp-core` cobre permissão, caixa, totais e alerta; web reexporta sem regressão nos testes de alerta.
3. Usuário com `tables` vê só mesas da própria `enterpriseId`.
4. Usuário sem `tables` não opera o salão.
5. Abrir comanda, enviar pedido e a cozinha/Kanban web recebem o pedido em preparo.
6. Fechar comanda grava venda `channel: 'table'` no caixa aberto, com pagamento e taxa 10% quando ligada.
7. Caixa fechado bloqueia pedido, fechamento e PDV.
8. Os 3 alertas vibram e notificam com tela bloqueada; toque abre a mesa.
9. Com `pos`, PDV vende com busca e código de barras.
10. Sem `pos`, a aba PDV não aparece.
11. Textos de UI em `pt`/`en`/`es`, padrão `pt`.
12. Nenhum secret no git.

## 17. Implementation notes (for the plan, not code yet)

Ordem sugerida da spec → plano:

1. `erp-core` + testes + reexports web
2. Scaffold `app/` Expo + Firebase Auth + guards
3. API Firestore do app (leitura + mesas + venda PDV)
4. Telas Mesas / Comanda / Alertas / PDV / Conta
5. Push nativo + payload FCM android/apns
6. i18n, EAS, typecheck, smoke, mobile-agent-testers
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
