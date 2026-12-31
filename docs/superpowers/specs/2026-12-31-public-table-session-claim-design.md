# Design: Conta pública da mesa, reivindicação e taxa de 10%

**Date:** 2026-12-31
**Status:** Approved
**Repo paths:** `functions/`, `src/sections/public-store/`, `src/api/firestore/`, `src/sections/pos/tables/`, `app/`
**Approach:** Token de reivindicação na Function `getPublicOrderStatus` (Approach 1)

## 1. Context

A página pública `/p/:slug/mesa/:tableCode` mostra “Você está na Mesa XX”. A Conta só ganha contagem quando `getPublicOrderStatus` devolve `orders`. Hoje `loadPublicTableStatus` exige telefone com 10+ dígitos e `phonesMatch` com `tableSessions.customerPhone`. Sem isso, devolve `session: null` e `orders: []`.

O pedido QR grava telefone e o navegador salva `erp.publicTableRequester.${slug}.${tableCode}`. Por isso a mesa-02, pedida pelo QR, aparece naquele navegador.

O app do garçom e o CRM abrem comanda com telefone opcional. Pedido lançado pelo garçom na mesa-01, sem telefone na sessão, some da Conta pública mesmo com a comanda aberta no salão.

`placeOnlineOrder` de mesa ainda junta sessão pelo nome quando o telefone não casa. Isso mistura solicitantes.

Na faixa da vitrine, `Parcial` usa `tableStatus.session.total` sem os 10%. A Conta já mostra Subtotal, Taxa de serviço (10%) e Total. Exemplo: 83,60 + 8,36 = 91,96.

Esta spec é a fatia A. Push de cozinha, baixa de `pronto` no app e OTP ficam fora.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Conta pública por comanda + identidade nome/telefone + máscara CRM + Parcial com 10%. |
| Abordagem | Function pública. Sem leitura Firestore no navegador da mesa. |
| Visibilidade | Cliente vê só a própria comanda. Outra pessoa na mesma mesa não vê essa conta. |
| Identidade | Nome + telefone completo no cliente e no garçom (app e CRM). |
| Máscara | `formatPhoneBr`: `(11) 99999-9999` (11 dígitos) ou `(11) 9999-9999` (10 dígitos). Persistência em dígitos. |
| Sem dono | Comanda aberta sem telefone é `unclaimed`. Cliente informa nome+telefone, vê a lista, escolhe, primeiro ganha. |
| Match de pedido QR | Só por telefone. Fim do atalho por nome. |
| Acesso posterior | Telefone da sessão **ou** `claimToken` do navegador. |
| Token | 24 bytes `base64url`. Firestore guarda só SHA-256 hex. Token em claro só na resposta e no `localStorage`. |
| Taxa no Parcial | Mesmo resumo da Conta: taxa padrão ligada, total com 10%. Checkbox de pagamento não altera o Parcial. |
| PDV | Telefone do PDV continua opcional. Fora desta fatia. |
| OTP / SMS | Fora. Quem souber o telefone ainda abre a conta. |

## 3. Goals

1. Pedido do garçom aparece na Conta pública depois que o cliente se identifica ou reivindica a comanda.
2. Cada sessão aplica só ao solicitante certo. Telefone ou navegador reivindicante autoriza a leitura.
3. Garçom no app e no CRM não abre nem lança comanda sem nome e telefone mascarado.
4. Parcial da vitrine igual ao Total da Conta quando a taxa padrão está ligada.

## 4. Non-goals

- Push `expo-notifications`, FCM de cozinha `pronto`, baixa de status no app.
- OTP, App Check novo, mudança de rules para o público ler `tableSessions`.
- Somar taxa no documento `tableSessions.total` (continua subtotal dos pedidos).
- Flag nova de loja para ligar/desligar 10%. O padrão atual da Conta permanece: taxa ligada no resumo.
- Máscara de telefone no PDV.

## 5. Architecture

`getPublicOrderStatus` continua a única porta pública de status, reivindicação e chamado de mesa. `placeOnlineOrder` continua criando pedido de mesa.

O navegador não lê `enterprises/{enterpriseId}/tableSessions` nem `onlineOrders`. Rules atuais já exigem permissão de salão/PDV.

Três escritores da identidade `customerName` + `customerPhone` (10 ou 11 dígitos):

- Página `/p/:slug/mesa/:tableCode`
- App do garçom (`openNewTableSession`, `submitWaiterTableOrder`)
- CRM `/dashboard/pos/tables` (`openNewTableSession` em `src/api/firestore/tables.ts`)

Campos novos na sessão, escritos só pelo Admin SDK / Function, exceto telefone que o garçom já grava no client autenticado:

- `customerPhone`: dígitos
- `claimTokenHash`: SHA-256 hex
- `claimedAt`: ISO
- `claimedBy`: `customer` \| `waiter`

Sessão aberta pelo garçom com telefone nasce com `claimedBy: 'waiter'`. Sem hash até o primeiro acesso público bem-sucedido por telefone; aí a Function gera o token daquele navegador.

Sessão antiga sem telefone: `unclaimed`. Visível no app/CRM. Invisível na Conta pública até reivindicar.

## 6. Data flow

### 6.1 Leitura pública

`getPublicOrderStatus` com `tableCode` aceita `customerPhone` e `claimToken`.

Match, só sessões `status === 'open'` da `tableId` resolvida pelo QR:

1. `claimToken` cujo hash igual a `claimTokenHash`
2. Senão, telefone completo igual a `customerPhone` da sessão
3. Senão, `session: null`, `orders: []`

No máximo uma sessão. Pedidos filtrados por `tableSessionId`. Conta usa `orders.length` dessa lista.

Telefone completo sem match: a mesma resposta inclui `claimableSessions`: `{ id, customerName, orderCount }[]` das sessões `unclaimed` daquela mesa. Sem telefone alheio. Sem total das outras comandas.

Sem telefone e sem token: mesa (número, alerta, se aceita pedido), `session: null`, `orders: []`, sem `claimableSessions`.

Match por telefone em sessão ainda sem hash: a Function grava hash e devolve `claimToken` uma vez. A página persiste o token.

### 6.2 Reivindicação

Ação `claimTableSession` no mesmo callable: `slug`, `tableCode`, `sessionId`, `customerName`, `customerPhone`.

Transação:

- Sessão existe, `open`, mesma mesa, sem telefone e sem hash
- Telefone completo; nome do reivindicante obrigatório
- Telefone ainda não é dono de outra sessão `open` da mesma mesa
- Grava telefone, nome se o da sessão estiver vazio, `claimTokenHash`, `claimedAt`, `claimedBy: 'customer'`
- Devolve `claimToken` + `tableStatus` já autorizado

Corrida: segundo pedido recebe `already-exists`.

Não há ação `listClaimableTableSessions` separada. A lista vem no status.

### 6.3 Pedido QR

`placeOnlineOrder` com `deliveryType: 'table'`:

- Exige telefone completo (já exige na UI; a Function passa a recusar incompleto)
- Junta só por telefone
- Cria sessão `openedByType: 'customer'`, `claimedBy: 'customer'` se não houver match
- Gera token se a sessão ainda não tiver hash
- Devolve `claimToken` para o `localStorage`

### 6.4 Garçom

`openNewTableSession` no app e no CRM recusa telefone incompleto.

`submitWaiterTableOrder` no app (`app/src/api/tables.ts`) e no CRM (`src/api/firestore/tables.ts`) recusa se a sessão ativa não tiver telefone completo. Sessão antiga sem telefone: a UI pede o número antes de enviar à cozinha e grava na sessão.

Garçom autenticado continua vendo todas as comandas da mesa.

### 6.5 Poll

Intervalo atual de 12 s. Envia telefone e token salvos.

### 6.6 Parcial e Conta

`session.subtotal` e `session.total` públicos continuam a soma dos pedidos, sem taxa.

Cálculo de cobrança: `computeTableSessionTotals({ orderTotals: [subtotal], includeServiceFee: true })`.

Com sessão autorizada e subtotal 83,60:

- Faixa: `Solicitante: Joao · Parcial: R$ 91,96`
- Conta: Subtotal R$ 83,60; Taxa de serviço (10%) R$ 8,36; Total R$ 91,96

O checkbox “Pagar a taxa de serviço” no passo de pagamento não muda o Parcial da vitrine.

## 7. Components

### Functions — `functions/online-orders.js`

- Estender `loadPublicTableStatus`
- Ação `claimTableSession` em `exports.getPublicOrderStatus`
- `placeOnlineOrder` de mesa: match só telefone; devolver `claimToken`
- Rate limit Firestore por IP + slug: status 40/min; claim 8/10 min. Estouro: `resource-exhausted`

Helper de hash: `crypto.createHash('sha256')`, igual ao restante de `functions/`.

Lógica pura de match, claim e dígitos vive em `functions/online-orders-domain.js`, com testes em `functions/online-orders-domain.test.cjs`.

### API web — `src/api/firestore/online-orders.ts`

- `getPublicTableSessionStatusCf(slug, tableCode, customerPhone?, claimToken?)`
- `claimTableSessionCf`
- `PublicTableSessionStatus.claimableSessions?`
- `placeOnlineOrderCf` de mesa lê `claimToken` da resposta

### Página pública

- `public-storefront-view.tsx`: storage `{ firstName, phone, claimToken }`. Conta sem identidade não mostra contagem. Parcial com total + 10%.
- Diálogo novo de identificação/reivindicação: nome, telefone `formatPhoneBr`, lista `claimableSessions`, botão reivindicar. Abre ao tocar Conta sem sessão autorizada, ou quando o status trouxer `claimableSessions`.
- `public-table-order-dialog.tsx`: máscara já existe. Pedido persiste token.
- `public-table-tracker-drawer.tsx`: só `tableStatus.orders` da sessão autorizada. Totais com 10% inalterados no resumo.

### App do garçom

- `app/src/lib/phone-br.ts`: mesma regra de `src/utils/br-docs.ts` (`formatPhoneBr`, `isCompletePhoneBr`, `digitsOnly`). O app não importa `src/utils`.
- `open-comanda.tsx`: telefone obrigatório e mascarado
- `table-menu.tsx` + `app/src/api/tables.ts`: bloquear envio sem telefone na sessão
- `table/[tableId].tsx`: telefone mascarado; valor da comanda já usa `openSessionChargeAmount` (10%)

### CRM

- `table-session-drawer.tsx`: telefone deixa de ser “opcional”; criar exige `isCompletePhoneBr`
- `src/api/firestore/tables.ts` `openNewTableSession` e `submitWaiterTableOrder`: recusam telefone incompleto

### i18n

Chaves novas em `src/locales/langs/{pt,en,es}` e `app/src/locales/{pt,en,es}.json`. Feedback padrão em português.

### Tipos

`packages/erp-core/src/tables.ts` `TableSession` ganha `claimedAt?`, `claimedBy?`. Sem `claimTokenHash` no tipo do client.

## 8. Errors

| Caso | Código | UI |
|------|--------|----|
| Telefone incompleto | `invalid-argument` | Pede o número de novo |
| Token inválido ou de outra mesa | tratado como não identificado | Conta vazia; sem dizer se a comanda existe |
| Sessão já reivindicada | `already-exists` | Toast; recarrega a lista |
| Sessão fechada, outra mesa, id inventado | `not-found` | Toast genérico |
| Telefone já dono de outra comanda na mesa | devolve a sessão desse telefone | Não reivindica a segunda |
| Rate limit | `resource-exhausted` | Pede para esperar; sem retry em loop |
| Garçom sem telefone | validação client + API | Alert/toast; não grava |
| Caixa fechado | regra atual | Inalterado |
| Poll 12 s falha | — | Mantém último status autorizado |

Token não entra em log, toast ou URL.

## 9. Testing

Domínio Function:

- Sem telefone e sem token: zero pedidos
- Telefone da comanda: só os pedidos dela
- Token válido: só os pedidos dela
- Token de outra sessão: vazio
- Duas comandas na mesma mesa: A não vê B
- Reivindicação: primeiro ganha; segundo `already-exists`
- Pedido QR não junta só pelo nome
- 83,60 → taxa 8,36 → total 91,96

App: máscara e recusa de telefone incompleto em `openNewTableSession`.

Web: schema do diálogo de mesa e do diálogo de reivindicação exigem telefone completo.

Rules: público continua sem leitura de `tableSessions`. Sem suíte emulator nova se o arquivo de testes de rules ainda não existir.

Smoke após deploy da Function: mesa-01 com pedido do garçom; cliente identifica; Conta lista pedidos e status; Parcial com 10%; outro navegador sem telefone/token não vê a conta.

Qualidade: `eslint --fix`, `eslint --max-warnings=0`, `tsc --noEmit` nos `.ts`/`.tsx` tocados. App: lint/typecheck Expo.

## 10. Security notes

- Isolamento público é a Function, não a UI.
- `enterpriseId` continua vindo do slug em `publicStoreIndex`, não do client autenticado da mesa.
- Telefone em `localStorage` do navegador da mesa já existe hoje. Token novo segue o mesmo storage, escopo slug+mesa.
- XSS no hosting continua débito enquanto CSP de produção estiver ausente. Esta fatia não adiciona `dangerouslySetInnerHTML`.
- Preço do pedido de mesa continua débito L1 já conhecido (`placeOnlineOrder` / write do garçom). Esta fatia não recalcula catálogo.

## 11. Out of this slice (later)

1. App do garçom: status de cada pedido e baixa de `pronto`
2. Push de chamado do cliente e de cozinha `pronto` (`expo-notifications` já está no app)
