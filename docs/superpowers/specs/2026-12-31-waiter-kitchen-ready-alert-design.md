# Design: Alerta de cozinha Pronto e baixa de salvaguarda no app do Garçom

**Date:** 2026-12-31
**Status:** Approved
**Repo paths:** `app/`, `functions/online-orders.js`, `functions/online-orders-domain.js`, `functions/table-alerts.js`
**Approach:** FCM no `ready` de pedido de mesa + listener Firestore de fallback + Entregar também em Na cozinha, com confirmação (Approach 1)

## 1. Context

O app já registra `expo-notifications` e token FCM em `members.fcmTokens`. Esse canal hoje serve só o chamado da mesa (`pendingAlert` + `sendTableAlertPush`). Quando a cozinha marca Pronto no KDS, o app não dispara push, banner nem som de Pronto. A tela da mesa só atualiza a linha se o garçom já estiver nela.

Fatia B deixou Entregar visível só em `ready` e o servidor recusa `preparing` → `delivered`. Se a cozinha não marca Pronto, o prato fica preso e o garçom não consegue baixar pelo app.

Decisões desta fatia, pedidas pelo usuário:

- Conferir e aplicar alerta de status Pronto via `expo-notifications`.
- Salvaguarda: se a cozinha não alterar o status, o garçom marca Entregue no app.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Push/banner de Pronto + Entregar de salvaguarda. |
| Abordagem | Function envia FCM quando pedido de mesa passa a `ready`. App escuta Firestore como fallback. Entregar aparece em Na cozinha e em Pronto. |
| Canal nativo | Reusa token FCM, canal Android `table-alerts`, handler de tap e `AlertBanner` já existentes. Sem pacote novo. Sem Expo Push Service. |
| Quem recebe | Mesma regra de `memberReceivesAlert`: admin/gestor, garçom da mesa se houver `waiterUid`, operador com `tables` ou `pos`. |
| Quando envia | Transição efetiva de pedido `deliveryType === 'table'` para `ready`. Retry já `ready` não reenvia. Retirada e delivery fora. |
| Foreground | Handler atual suprime o banner do sistema. App mostra `AlertBanner`. Tap abre `/table/[tableId]`. |
| Fallback | Listener de pedidos `ready` de mesa. Primeiro snapshot silencioso. Sem permissão de push o banner in-app continua. |
| Mesa aberta | Se o garçom já está naquela mesa, o banner de Pronto não aparece. A linha da comanda atualiza pelo listener da tela. |
| Loop 6 s | Continua só no chamado da mesa. Pronto não dispara o loop. |
| Entregar | Visível se o status for `accepted`, `preparing`, `ready` ou `out_for_delivery`. Some em `delivered`. |
| Confirmação | Se o status gravado não for `ready`, o app pede confirmação antes da callable. Em `ready`, Entregar segue direto. |
| Guarda servidor | Pedido de mesa passa a `delivered` a partir de `accepted`, `preparing`, `ready` ou `out_for_delivery`. Já `delivered` é idempotente. Destino `out_for_delivery` continua recusado. Cozinha continua marcando `ready`. |
| CRM | A mesma Function atende o CRM. A salvaguarda vale no servidor para app e CRM. Esta fatia não muda a lista online do CRM. |
| Auth | `assertTenantPosAccess` atual. App envia `enterpriseId` da sessão do garçom. |
| Caixa | Entregar de salvaguarda funciona com caixa fechado. |
| Fechar comanda | Lote atual inalterado. |
| Rules | Sem mudança. Débito: client ainda pode gravar `fulfillmentStatus`. |
| Deploy | Function só sobe quando o usuário pedir. Sem commit a menos que o usuário peça. |

## 3. Goals

1. Cozinha marca Pronto. Garçom com o app em segundo plano recebe a notificação nativa e, ao tocar, abre a mesa.
2. App em primeiro plano mostra o banner de Pronto, salvo se a mesa já estiver aberta.
3. Sem push, o listener Firestore ainda mostra o banner.
4. Pedido Na cozinha mostra Entregar. Garçom confirma e o servidor grava `delivered`.
5. Pedido Pronto continua com Entregar direto.

## 4. Non-goals

- Loop sonoro de 6 s no Pronto.
- Tela nova de Alertas para pedidos prontos.
- Recálculo de preço de catálogo.
- Travar `fulfillmentStatus` nas Firestore rules.
- Mudar o fechamento da comanda.
- Deploy de Function sem pedido do usuário.
- Commit sem pedido do usuário.

## 5. Architecture

Quatro unidades:

1. **Domínio** (`evaluateTableFulfillmentTransition`): libera `delivered` de salvaguarda em pedido de mesa.
2. **Push** (`functions/table-alerts.js`): `formatKitchenReadyCopy` + `sendKitchenReadyPush`, reusando coleta de tokens e prune.
3. **Function** (`updateOnlineOrderStatus`): depois da transição efetiva para `ready` em pedido de mesa, dispara o push. Falha de FCM não desfaz o status.
4. **App**: listener de prontos, banner, tap, Entregar com confirmação.

`enterpriseId` da query do app vem da sessão Firebase do garçom. Isolamento real continua nas rules de leitura de `onlineOrders` e na Function.

## 6. Data model

Campos já existentes em `enterprises/{enterpriseId}/onlineOrders/{orderId}`:

- `deliveryType`, `tableId`, `tableNumber`, `tableSessionId`, `waiterUid`
- `status`, `fulfillmentStatus`, `code`

Payload FCM `data` (strings):

- `type`: `kitchen_ready`
- `alertId`: `ready:{orderId}`
- `orderId`, `tableId`, `tableNumber`, `code`
- `title`, `body`

Tipo novo no app:

```ts
export type KitchenReadyOrder = {
  id: string;
  tableId: string;
  tableNumber: string;
  code: string;
};
```

## 7. Data flow

### 7.1 Cozinha marca Pronto

KDS chama `updateOnlineOrderStatus` com `ready`. Function grava `ready` e `readyAt` se vazio. Se `deliveryType === 'table'` e o valor anterior não era `ready`, chama `sendKitchenReadyPush`. Sem tokens: `{ sent: 0 }`. Erro de FCM: `console.error`, status permanece `ready`.

Copy PT da Function, no mesmo padrão do chamado:

- title: `Mesa {n}: pedido pronto` ou `Mesa: pedido pronto`
- body: `Pedido #{code} pronto para entregar` ou `Pedido pronto para entregar`

### 7.2 App

Registro de push permanece `registerPushNotifications`.

Listener `subscribeReadyTableOrders(enterpriseId, cb)`:

- query: `fulfillmentStatus == 'ready'`, `limit(50)`
- callback filtra `status === 'accepted'` e `deliveryType === 'table'`
- `enterpriseId` da sessão

Primeiro snapshot: marca `ready:{orderId}` como visto, sem banner.

Snapshots seguintes: pedido novo em `ready` gera banner, exceto se `viewedTableId` for o `tableId` do pedido.

FCM em foreground: se `type === 'kitchen_ready'`, marca `alertId` como visto e mostra banner, com a mesma exceção da mesa aberta.

Tap e cold-start já navegam por `tableId`. Sem `tableId`, ignora.

### 7.3 Entregar

`canDeliverTableOrder` verdadeiro para `accepted`, `preparing`, `ready`, `out_for_delivery`.

Toque:

1. `ready`: chama `deliverTableOrder` como hoje.
2. Outro status entregável: `Alert.alert` com Cancelar e Entregar. Confirmar chama a mesma callable com `delivered`.

Function, em transação:

1. Pedido existe. `status === 'accepted'`.
2. Mesa + destino `delivered`:
   - atual `delivered`: sucesso idempotente, sem WhatsApp
   - atual `accepted` \| `preparing` \| `ready` \| `out_for_delivery`: grava `delivered`
   - outro valor: `failed-precondition`
3. Mesa + destino `out_for_delivery`: `failed-precondition`
4. Destino `ready` em pedido de mesa segue permitido.

WhatsApp `orderDelivered` só na transição efetiva.

## 8. UI

Tela da mesa:

- Botão **Entregar** também na linha Na cozinha
- Confirmação nativa `Alert.alert`
- Toque mínimo 44. Botão do kit, `size="small"`, `variant="soft"`
- Tokens `@erp/design-tokens` e kit `app/src/components/ui/`

Banner: mesmo `AlertBanner`. Copy in-app traduzida. Copy FCM em PT, igual ao chamado atual.

i18n (`app/src/locales/{pt,en,es}.json`):

| Chave | pt | en | es |
|-------|----|----|----|
| `tables.order.deliverConfirmTitle` | Cozinha ainda não marcou Pronto | Kitchen has not marked Ready | La cocina aún no marcó Listo |
| `tables.order.deliverConfirm` | Entregar este pedido mesmo assim? | Deliver this order anyway? | ¿Entregar este pedido de todos modos? |
| `tables.order.deliverCancel` | Cancelar | Cancel | Cancelar |
| `tables.ready.bannerTitle` | Mesa {number}: pedido pronto | Table {number}: order ready | Mesa {number}: pedido listo |
| `tables.ready.bannerTitleFallback` | Mesa: pedido pronto | Table: order ready | Mesa: pedido listo |
| `tables.ready.bannerBody` | Pedido #{code} pronto para entregar | Order #{code} ready to deliver | Pedido #{code} listo para entregar |
| `tables.ready.bannerBodyFallback` | Pedido pronto para entregar | Order ready to deliver | Pedido listo para entregar |

## 9. Error handling

| Caso | Servidor | App |
|------|----------|-----|
| Entregar `ready` | grava `delivered` | linha Entregue |
| Entregar `preparing` após confirmar | grava `delivered` | linha Entregue |
| Cancelar confirmação | — | nada grava |
| Pedido já `delivered` | sucesso idempotente | linha permanece Entregue |
| Pedido de outra empresa | `permission-denied` | `error.permissionDenied` |
| Sem rede | — | `tables.error.noNetwork` |
| FCM falha | status `ready` permanece | fallback Firestore |
| Listener de prontos falha | — | chamado da mesa segue; Pronto depende de FCM |
| Sem permissão de push | — | listener Firestore mostra banner |
| Mesa já aberta | — | sem banner; linha atualiza |
| Caixa fechado | — | Entregar ativo |

Erro de Function sem stack na UI. Sem retry em loop. Sem PII nova em log.

## 10. Testing

Domínio:

- Mesa + `preparing` + `delivered` → allow
- Mesa + `accepted` + `delivered` → allow
- Mesa + `ready` + `delivered` → allow
- Mesa + `delivered` + `delivered` → idempotent
- Mesa + destino `out_for_delivery` → deny
- Mesa + `preparing` + `ready` → allow
- Delivery + `ready` + `delivered` → allow

Push helper:

- title/body com número e código
- fallback sem número/código
- `memberReceivesAlert` inalterado (já coberto pelo chamado)

App:

- `canDeliverTableOrder` aceita preparing/ready e recusa delivered
- `needsDeliverConfirm` verdadeiro fora de `ready`
- `collectNewKitchenReady` ignora primeiro snapshot e mesa já vista
- lint/typecheck Expo
- `tsc --noEmit` na raiz se `.ts` web for tocado (não esperado)

Smoke local (honesto se não rodar):

1. Cozinha marca Pronto. Banner ou push no app. Tap abre a mesa. Linha Pronto.
2. Pedido Na cozinha: Entregar pede confirmação. Confirmar vira Entregue.
3. Pedido Pronto: Entregar sem confirmação.
4. App na mesa do pedido: Pronto atualiza a linha sem banner.
5. Push nativo em device físico: not-run se só houver simulador/web.
6. Function ainda não deployada: smoke de guarda e FCM contra produção = not-run.

## 11. Security notes

- Isolamento de leitura: rules `onlineOrders` + `enterpriseId` da claim.
- Isolamento da baixa: Function `assertTenantPosAccess` + path da empresa.
- Push lê `members` com Admin SDK e envia só tokens daquela empresa.
- `data` do FCM leva `tableId`, `orderId`, `code`, número da mesa. Sem telefone, sem token.
- Salvaguarda `preparing` → `delivered` amplia o que um operador autenticado do tenant pode gravar via Function. Continua exigindo auth e tenant. Operador sem claim de outra empresa segue recusado.
- Rules ainda permitem write direto de `fulfillmentStatus`. Débito conhecido.
- `assertTenantPosAccess` não lê `members.permissions`. Débito pré-existente.
- Preço do pedido de mesa continua client-trust (L1 já aberto).
- CSP Amplify ausente: débito XSS web. App nativo fora desse hosting.
- Persistência Auth do app permanece no adapter SecureStore já existente. Esta fatia não grava token FCM fora de `members.fcmTokens`.

## 12. Out of this slice (later)

1. Deploy de `updateOnlineOrderStatus` e do push de Pronto
2. Rules que recusem write de `fulfillmentStatus` pelo client
3. Fechar comanda via Function
4. Status de pedidos no drawer do CRM de mesas
5. Loop sonoro específico de Pronto
