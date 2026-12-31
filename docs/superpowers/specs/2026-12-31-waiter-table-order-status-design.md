# Design: Status do pedido e baixa de Pronto no app do Garçom

**Date:** 2026-12-31
**Status:** Approved
**Repo paths:** `app/`, `functions/online-orders.js`, `functions/online-orders-domain.js`, `src/api/firestore/online-orders.ts` (contrato da Function já existente)
**Approach:** Lista na tela da mesa + `updateOnlineOrderStatus` com guarda `ready` → `delivered` (Approach 1)

## 1. Context

A tela `/table/[tableId]` do app lista comandas abertas com Menu e Pré-conta. Não mostra pedidos nem etapa de cozinha.

Pedido de mesa (garçom ou QR) nasce `status: 'accepted'` e `fulfillmentStatus: 'preparing'`. O KDS e o display da cozinha chamam `updateOnlineOrderStatus` com `ready`. Hoje essa Function aceita qualquer etapa válida e permite pular de `preparing` para `delivered`.

Fechar comanda no app (`app/src/api/tables.ts`) e no CRM (`src/api/firestore/tables.ts`) ainda grava `fulfillmentStatus: 'delivered'` no `writeBatch` do client, inclusive se a cozinha não marcou Pronto.

Fatia A (Conta pública) deixou esta baixa para depois. Push de chamado e de cozinha Pronto fica na fatia C.

Decisões do usuário nesta fatia:

- Superfície: app do garçom, tela da mesa.
- Entregar só quando o pedido estiver `ready`.
- Cozinha continua marcando Pronto no KDS.
- CRM de mesas não ganha a lista nesta fatia.
- Caixa fechado não bloqueia Entregar.
- Fechar comanda permanece o lote atual.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Status de cada pedido na tela da mesa + baixa Pronto → Entregue. |
| Abordagem | App lê `onlineOrders`. Entregar usa a callable `updateOnlineOrderStatus`. Sem Function nova. Sem escrita de `fulfillmentStatus` no client desta ação. |
| Superfície | Card da comanda em `/table/[tableId]`. |
| Lista | Pedidos `status === 'accepted'` cuja `tableSessionId` é uma comanda aberta desta mesa. Recusado e cancelado fora. |
| Status na UI | `preparing` e `accepted` → Na cozinha. `ready` → Pronto. `delivered` → Entregue. `out_for_delivery` em pedido de mesa aparece como Pronto (etapa inválida para mesa; Entregar continua disponível só se o valor gravado for `ready`). |
| Entregar | Visível só se `fulfillmentStatus === 'ready'`. Chama a Function com `delivered`. |
| Guarda servidor | Pedido `deliveryType === 'table'` só passa a `delivered` se o valor atual for `ready`. Pedido já `delivered` devolve sucesso (idempotente). |
| Outras etapas | Pedido de mesa recusa `out_for_delivery`. Retirada e delivery na lista online seguem o avanço atual. Cozinha continua marcando `ready`. Pedido de mesa no CRM também exige `ready` antes de `delivered`. |
| Auth | Mesmo `assertTenantPosAccess` atual: claim `enterpriseId` + papel `admin` \| `gestor` \| `operador` ou `platformAdmin`. |
| Tenant | Function usa o `enterpriseId` do payload e recusa se a claim for outra empresa. App envia o `enterpriseId` da sessão do garçom. |
| Caixa | Entregar funciona com caixa fechado. Menu e abrir comanda continuam bloqueados. |
| Fechar comanda | Lote atual inalterado. Pedido ainda `preparing` ou `ready` vira `delivered` no fechamento. |
| Rules | `onlineOrders` update do client permanece `pos` ou `tables`. Débito: client ainda pode gravar `fulfillmentStatus`. Esta fatia não trava as rules. |
| Push | Fora. Fatia C. |
| Deploy | Function só sobe quando o usuário pedir. Sem commit a menos que o usuário peça. |

## 3. Goals

1. Garçom abre a mesa e vê, em cada comanda, código, itens e etapa de cada pedido aceito.
2. Quando a cozinha marca Pronto, o botão Entregar aparece nesse pedido.
3. Entregar grava `delivered` só se o servidor vir `ready` em pedido de mesa.
4. Pular de Na cozinha para Entregue pela Function falha em pedido de mesa.

## 4. Non-goals

- Push `expo-notifications` / FCM de chamado ou de Pronto.
- Lista de status no drawer do CRM `/dashboard/pos/tables`.
- Recálculo de preço de catálogo (débito L1 já conhecido).
- Travar `fulfillmentStatus` nas Firestore rules.
- Mudar o fluxo de fechamento da comanda.
- OTP, App Check novo, deploy de Function sem pedido do usuário.

## 5. Architecture

Três unidades:

1. **Domínio** (`functions/online-orders-domain.js`): `evaluateTableFulfillmentTransition(order, nextStatus)` decide a guarda de mesa (`delivered` só a partir de `ready`; recusa `out_for_delivery`; idempotente se já `delivered`). Sem I/O.
2. **Function** (`updateOnlineOrderStatus`): lê o pedido, aplica a guarda em transação, grava etapa e timestamps, dispara WhatsApp como hoje.
3. **App**: listener de pedidos da mesa, linhas no card, callable `updateOnlineOrderStatus`.

O KDS (`src/sections/pos/kitchen/view/kitchen-kds-view.tsx`) e o display (`src/sections/pos/kitchen/display/pos-display-view.tsx`) continuam chamando a mesma Function com `ready`.

A lista online do CRM (`src/sections/pos/view/online-order-list-view.tsx`) continua avançando etapas. Em pedido de mesa, `delivered` passa a exigir `ready` no servidor. Isso vale para o CRM e para o app.

`enterpriseId` da query do app vem da sessão Firebase do garçom (`useWaiterSession`), não da rota. Isolamento real continua nas rules de leitura (`erpHasPerm` `tables` ou `pos` + path da empresa) e na Function.

## 6. Data model

Campos já existentes em `enterprises/{enterpriseId}/onlineOrders/{orderId}`:

- `tableId`, `tableSessionId`, `tableNumber`
- `status`: `pending` \| `accepted` \| `rejected` \| `cancelled`
- `fulfillmentStatus`: `pending` \| `accepted` \| `preparing` \| `ready` \| `out_for_delivery` \| `delivered` \| `rejected` \| `cancelled`
- `code`, `items[]` (`productName`, `qty`, …)
- `createdAt`, `readyAt`, `deliveredAt`, `updatedAt`

Tipo no app (novo, em `app/src/api/orders.ts`):

```ts
export type TableOrderFulfillment = 'accepted' | 'preparing' | 'ready' | 'out_for_delivery' | 'delivered';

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
```

`listSessionOrders` permanece para o fechamento da comanda. A tela da mesa usa o listener novo.

## 7. Data flow

### 7.1 Leitura

`subscribeTableOrders(enterpriseId, sessionIds, cb)` escuta `onlineOrders` pelas comandas abertas da tela. Query: `where('tableSessionId', 'in', chunk)` em fatias de até 10 ids, cada uma com `limit(50)`. Sem comanda aberta: lista vazia, sem listener.

Não usar só `tableId`: pedidos `accepted` de comandas já fechadas permanecem no histórico da mesa e estourariam um teto por `tableId`.

O callback filtra `status === 'accepted'` e junta as fatias. Pedidos QR e do garçom já gravam `tableSessionId`.

Ordenação: `createdAt` crescente. Sem `createdAt`, o pedido vai ao fim.

Sem cache AsyncStorage novo nesta fatia. Falha do listener: alerta na tela, lista de pedidos vazia até o próximo snapshot.

### 7.2 Entregar

App chama `httpsCallable('updateOnlineOrderStatus')` com `{ enterpriseId, orderId, fulfillmentStatus: 'delivered' }`.

Function, em transação:

1. Pedido existe. Senão `not-found`.
2. `status === 'accepted'`. Senão `failed-precondition` (igual hoje).
3. Se `deliveryType === 'table'` e o destino é `delivered`:
   - atual `delivered`: retorna `{ fulfillmentStatus: 'delivered' }` sem gravar de novo e sem reenviar WhatsApp
   - atual `ready`: grava `delivered`, `deliveredAt` se vazio, `updatedAt`
   - qualquer outro valor: `failed-precondition`
4. Se `deliveryType === 'table'` e o destino é `out_for_delivery`: `failed-precondition`
5. Destinos `accepted` \| `preparing` \| `ready` em pedido de mesa seguem o comportamento atual (cozinha marca Pronto).
6. Pedido que não é mesa: comportamento atual, sem a guarda nova.

WhatsApp `orderDelivered` só dispara na transição efetiva para `delivered`, não no retry idempotente.

### 7.3 Cozinha

KDS continua: `preparing` → Function `ready`. A lista do app atualiza pelo listener.

### 7.4 Fechar comanda

Inalterado. O lote marca todos os pedidos da sessão como `delivered`, mesmo os que ainda estavam Na cozinha.

## 8. UI

Em cada card de comanda, abaixo do cabeçalho (nome, telefone mascarado, valor):

- Título de seção traduzido: Pedidos
- Uma linha por pedido: `#código`, itens `qty × nome` (máx. 3 linhas; o resto `+N`), texto de status
- Botão **Entregar** (`Button` do kit, `size="small"`, `variant="soft"`) só em `ready`
- Toque mínimo 44. Espaço múltiplo de 8. Radius de card 16. Radius de botão 8.
- Tokens do CRM via `@erp/design-tokens` e kit `app/src/components/ui/`
- Comanda sem pedido aceito: texto traduzido Nenhum pedido
- Entregar em andamento: botão `disabled` naquele pedido
- Erro: `Alert` do kit no card da comanda, mensagem de `mapWriteError`

i18n (`app/src/locales/{pt,en,es}.json`):

| Chave | pt | en | es |
|-------|----|----|----|
| `tables.orders` | Pedidos | Orders | Pedidos |
| `tables.orders.none` | Nenhum pedido | No orders | Ningún pedido |
| `tables.order.preparing` | Na cozinha | In the kitchen | En cocina |
| `tables.order.ready` | Pronto | Ready | Listo |
| `tables.order.delivered` | Entregue | Delivered | Entregado |
| `tables.order.deliver` | Entregar | Deliver | Entregar |
| `tables.order.moreItems` | +{count} | +{count} | +{count} |
| `tables.error.deliver` | Não foi possível marcar o pedido como entregue. | Could not mark the order as delivered. | No se pudo marcar el pedido como entregado. |

Não criar tema paralelo. Não usar MUI no app.

## 9. Error handling

| Caso | Servidor | App |
|------|----------|-----|
| Entregar pedido `ready` | grava `delivered` | listener mostra Entregue; botão some |
| Entregar pedido `preparing` | `failed-precondition` | botão nem aparece; se corrida, alerta `tables.error.deliver` |
| Pedido já `delivered` | sucesso idempotente | linha permanece Entregue |
| Pedido de outra empresa | `permission-denied` | alerta `error.permissionDenied` |
| Sem auth | `unauthenticated` | alerta genérico |
| Sem rede | — | `tables.error.noNetwork` |
| Listener falha | — | alerta; cards de comanda seguem visíveis |
| Caixa fechado | — | Entregar ativo; Menu bloqueado |
| Cozinha ainda não marcou Pronto | — | linha Na cozinha, sem botão |

Erro de Function sem stack na UI. Sem retry em loop.

## 10. Testing

Domínio (`functions/online-orders-domain.test.cjs`):

- Mesa + atual `ready` + destino `delivered` → allow
- Mesa + atual `preparing` + destino `delivered` → deny
- Mesa + atual `delivered` + destino `delivered` → idempotent
- Mesa + destino `out_for_delivery` → deny
- Delivery + atual `ready` + destino `delivered` → allow (sem guarda de mesa)
- Mesa + destino `ready` a partir de `preparing` → allow

Function: `node --check functions/online-orders.js`. Sem suíte emulator nova nesta fatia.

App:

- Typecheck/lint Expo nos arquivos tocados
- Sem teste de componente obrigatório; helper de mapeamento de status, se extraído, ganha teste unitário

CRM: lista online e KDS continuam compilando. `tsc --noEmit` na raiz se algum `.ts` web for tocado. O wrapper `updateOnlineOrderStatusCf` já existe; a mudança de contrato é só a recusa nova no servidor.

Smoke local (honesto se não rodar):

1. Lançar pedido na mesa no app. Linha Na cozinha. Sem Entregar.
2. KDS marca Pronto. Linha vira Pronto. Entregar aparece.
3. Garçom toca Entregar. Linha vira Entregue.
4. Caixa fechado: Entregar ainda funciona; Menu bloqueado.
5. Function recusa Entregar com pedido ainda `preparing` (chamada direta ou corrida).

Qualidade nos `.ts`/`.tsx` tocados: `eslint --fix`, `eslint --max-warnings=0`, `tsc --noEmit`. App: lint/typecheck Expo.

## 11. Security notes

- Isolamento de leitura: rules `onlineOrders` + `enterpriseId` da claim. Listener usa esse id.
- Isolamento de escrita da baixa: Function `assertTenantPosAccess` + path `enterprises/{enterpriseId}/onlineOrders/{orderId}`.
- Guarda `ready` → `delivered` vale no servidor para o app e para o CRM.
- Rules ainda permitem ao staff com `tables` ou `pos` gravar `fulfillmentStatus` direto. Débito conhecido. Fechar comanda depende disso hoje.
- `assertTenantPosAccess` não lê `members/{uid}.permissions`. Operador autenticado no tenant passa, igual ao restante das callables de PDV. Débito pré-existente.
- Preço do pedido de mesa continua client-trust (L1 já aberto). Esta fatia não recalcula catálogo.
- CSP Amplify ausente: débito XSS web. App nativo fora desse hosting.
- Sem token, senha ou PII em log novo. Telefone da comanda na tela continua mascarado.

## 12. Out of this slice (later)

1. Push de chamado do cliente e de cozinha Pronto (`expo-notifications` já está no app)
2. Login do garçom por QR (fatia paralela, ledger incompleto)
3. Status de pedidos no drawer do CRM de mesas
4. Rules que recusem write de `fulfillmentStatus` pelo client
5. Fechar comanda via Function
6. Commit/push Amplify da fatia A
