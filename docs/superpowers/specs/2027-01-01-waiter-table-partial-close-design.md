# Design: Fechamento parcial da comanda (garçom + restante no CRM)

**Date:** 2027-01-01
**Status:** Approved
**Repo paths:** `app/` (Expo), `src/` (CRM web), `functions/`, `packages/erp-core`, `firestore.rules`
**Depends on:** identificação de mesa no working tree; contraste em `7a72496`

## 1. Context

Hoje o garçom e o CRM fecham a comanda inteira com `closeTableSession` no client: uma venda no caixa, pedidos `delivered`, sessão `closed`. O CRM público em `/p/:slug/mesa/:code` já mostra **O que você vai pagar** com 4 opções, mas isso só cria alerta (`bill_payment_*`) e não registra dinheiro.

O garçom precisa cobrar no caixa com as mesmas 4 opções. Parcela gera venda agora. A comanda fica aberta até o restante zerar. Preço, taxa, restante e venda são recusados no servidor.

Decisões travadas nesta conversa:

- Mesmas 4 opções do público: A conta toda / Escolher itens / Dividir por pessoa / Um valor.
- Cada parcela gera venda agora no caixa aberto. A sessão permanece `open` enquanto houver restante.
- Toggle da taxa 10% permanece. Com o toggle ligado, a taxa da parcela é proporcional ao subtotal escolhido.
- Cloud Function recalcula parcela, restante e venda. “A conta toda” também passa pela Function.
- App do garçom ganha as 4 opções. CRM web, nesta fatia, mostra já pago / falta pagar e fecha só o restante.
- Divisão em centavos; resto da divisão na última pessoa.
- Item pago fica bloqueado nas próximas parcelas.
- Uma forma de pagamento por parcela, lista atual: dinheiro, PIX, crédito, débito.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Fechamento parcial da comanda no app; Function de liquidação; CRM fecha só o restante. |
| Abordagem | Cloud Function dona de todo fechamento de mesa, parcial e conta toda. |
| Callable | `settleTableSessionPayment` em `functions/table-settlement.js`, exportado por `functions/index.js`. Fora de `erpActions`. |
| Quem chama | App (`app/src/api/tables.ts`) e CRM (`src/api/firestore/tables.ts`). UI não grava venda de mesa nem fecha sessão. |
| Tenant | `enterpriseId` da claim. Function recusa path/body de outro tenant. `platformAdmin` no app do garçom sem loja continua fora. |
| Permissão | Function lê `members/{uid}.permissions` e aplica a mesma regra de `erpHasPerm` para `tables` ou `pos`. Operador sem essa perm é recusado. Conferir só o `role` da claim não basta. |
| Caixa | Sem sessão de caixa aberta: recusa. Igual à regra atual de fechar comanda. |
| Itens | Chave estável `orderId:index` (mesmo padrão do drawer público). Linha inteira; qty parcial de uma linha fica fora desta fatia. |
| Pessoas | Stepper 2–20. Partes iguais em centavos sobre o subtotal restante, divididas pelas partes ainda não pagas; resto na última parte. Cada confirmação cobra **uma** parte. Depois do primeiro pagamento em modo pessoas, `peopleSplitCount` fica gravado e o stepper não muda. |
| Um valor | O número digitado é o que entra no caixa agora, `> 0` e `<=` restante com o toggle atual. Sem taxa extra em cima do valor digitado. |
| Taxa | Toggle por parcela. `full` / `items` / `people`: taxa = 10% do subtotal da parcela se ligado. `custom`: o valor digitado já é o total cobrado. |
| Restante | Servidor guarda `remainingSubtotal`. Tela mostra falta pagar com `computeTableSessionTotals` no restante e no toggle atual. |
| Fechamento | `remainingSubtotal == 0` (tolerância 0): pedidos da sessão `delivered`, sessão `closed`, mesa livre só se não houver outra sessão aberta. |
| Pedido público | Continua só alerta. Cliente não liquida a comanda. |
| 4 opções no CRM | Fora desta fatia. |
| NFC-e | Best-effort depois da venda gravada. Falha fiscal não desfaz a venda. |
| i18n | App: `app/src/locales/{pt,en,es}.json`. CRM: `src/locales/langs/{pt,en,es}/common.json`. Padrão `pt`. |
| Nativo | Sem `app.json`, `ios/`, `android/`, sem `prebuild --clean`. |
| Commit | Só se o usuário pedir. |

## 3. Goals

1. Na pré-conta do app, o garçom escolhe uma das 4 opções, a forma de pagamento e confirma.
2. Cada confirmação cria uma venda `completed` no caixa aberto, com valor recalculado no servidor.
3. Com restante `> 0`, a comanda e a mesa seguem abertas; itens pagos aparecem bloqueados.
4. Quando o restante zera, a sessão fecha como hoje e a mesa libera se não houver outra comanda.
5. No CRM, fechar comanda cobra só o que falta e usa a mesma Function.
6. Dois aparelhos não cobram o mesmo restante: a transação no servidor recusa a segunda escrita conflitante.

## 4. Non-goals

- AppModal, Pedido enviado, glass/tab bar, push nativo
- 4 opções no drawer do CRM
- Cliente pagar e fechar a mesa pelo cardápio público
- Várias formas de pagamento na mesma parcela
- Qty parcial de uma linha
- Recálculo de preço no PDV `createSale` (débito L1 já existente, fora desta fatia)
- Deploy automático da Function (o plano lista o comando; o usuário dispara)
- Commit sem pedido

## 5. Architecture

```
packages/erp-core/src/table-settlement.ts
  splitPeopleShares, allocateCustomToSubtotal, computeSliceCharge, itemKey

functions/table-settlement.js
  settleTableSessionPayment  transação Admin SDK

app/src/app/pre-bill.tsx
  4 opções + restante + chama settle

src/sections/pos/tables/table-session-drawer.tsx
  mostra já pago / falta pagar; fechar = splitMode full do restante

firestore.rules
  client não cria sale channel=table
  client não fecha tableSessions nem grava campos de liquidação
```

Fluxo:

1. UI envia `{ enterpriseId, sessionId, splitMode, paymentMethod, includeServiceFee, itemKeys?, peopleCount?, customAmount? }`.
2. Function autentica, confere tenant, perm, caixa aberto, sessão `open`.
3. Lê pedidos da sessão, monta itens e `remainingSubtotal` (sessão antiga: `amountPaid` ausente ⇒ restante = subtotal dos pedidos).
4. Calcula a parcela. Recusa modo incompleto, item já pago, valor acima do restante, `peopleCount` divergente do gravado.
5. Transação: cria `sales/{id}`, atualiza sessão (`amountPaid`, `remainingSubtotal`, `paidItemKeys`, `saleIds`, e campos de pessoas), e se zerou fecha sessão/pedidos/mesa.
6. NFC-e best-effort. Devolve `{ saleId, remainingSubtotal, remainingAmount, sessionClosed }`.

`closeTableSession` no client vira wrapper que chama a Function com `splitMode: 'full'`. A escrita da venda e do fechamento fica só na Function.

## 6. Data model

Coleção: `enterprises/{enterpriseId}/tableSessions/{sessionId}`

Campos novos (inglês):

| Campo | Tipo | Uso |
|-------|------|-----|
| `amountPaid` | number | Soma do que já entrou no caixa nesta sessão |
| `remainingSubtotal` | number | Subtotal ainda não coberto |
| `paidItemKeys` | string[] | Linhas já quitadas em `items` |
| `saleIds` | string[] | Vendas geradas pelas parcelas |
| `peopleSplitCount` | number opcional | Travado após o primeiro pagamento `people` |
| `peopleSharesPaid` | number | Quantas partes de pessoa já foram cobradas |

Sessão antiga sem esses campos: Function trata `amountPaid = 0`, `paidItemKeys = []`, `saleIds = saleId ? [saleId] : []`, `remainingSubtotal =` subtotal atual dos pedidos.

Venda nova: mesmo shape do fechamento atual (`channel: 'table'`, `tableSessionId`, `cashSessionId`, `payments: [{ method, amount }]`, `paidAmount`, `status: 'completed'`). `items` da venda:

- `full` / `items`: linhas cobradas nesta parcela, com preço do pedido gravado
- `people` / `custom`: uma linha sintética `productName` descritiva (`Parcela mesa` / `Valor informado`), `qty: 1`, `unitPrice` e `lineTotal` iguais ao subtotal alocado da parcela; `deliveryFee` recebe a taxa da parcela

`saleId` da sessão aponta para a última venda. `total` da sessão, ao fechar, é a soma das vendas da sessão.

## 7. Money rules

Helper puro em `erp-core` (sem Firebase). Function replica a mesma conta em JS e os testes do pacote são a fonte da regra.

**Itens.** Subtotal da parcela = soma dos `lineTotal` das chaves pedidas. Cada `lineTotal` vem do pedido gravado. Function recusa se o pedido não for da sessão.

**Pessoas.** Partes iguais em centavos sobre o `remainingSubtotal` atual, divididas por `peopleSplitCount - peopleSharesPaid`. A última parte não paga leva o resto dos centavos. Esta confirmação cobra uma parte e incrementa `peopleSharesPaid`. Se essa parte era a última, `remainingSubtotal` zera.

**Um valor.** `customAmount` limitado ao restante com toggle. Alocação: se toggle ligado, subtotal alocado = `roundMoney(customAmount / 1.1)` limitado ao `remainingSubtotal`; taxa = `customAmount - subtotal alocado`. Se desligado, subtotal alocado = `customAmount`, taxa = 0.

**A conta toda.** Cobra todo o `remainingSubtotal` mais taxa se o toggle estiver ligado.

**Taxa proporcional.** `roundMoney(sliceSubtotal * 0.1)` quando o toggle está ligado, modos `full` / `items` / `people`.

**Fechar.** Depois de aplicar a parcela, se `remainingSubtotal` arredondado for `0`, a sessão fecha. Novo pedido na mesma sessão depois de parcela paga: o client pode aumentar `subtotal`, `total`, `orderIds` e `remainingSubtotal` pelo subtotal do pedido novo; itens novos entram desbloqueados. O client continua impedido de diminuir o restante ou fechar a sessão. Na próxima liquidação a Function recalcula o restante a partir dos pedidos, `paidItemKeys` e valores já alocados.

## 8. UI

### 8.1 App pré-conta (`app/src/app/pre-bill.tsx`)

Mantém lista de itens, toggle da taxa, forma de pagamento, caixa fechado e botão de confirmar.

Acrescenta:

- Total da comanda, Já pago, Falta pagar
- Título **O que você vai pagar**
- 4 cartões no mesmo texto do público
- `items`: check nas linhas; linha em `paidItemKeys` desabilitada
- `people`: stepper 44px, mínimo 2, máximo 20; mostra valor da próxima parte
- `custom`: campo decimal até o restante
- CTA: **Registrar pagamento** enquanto a parcela não zera; **Fechar comanda** quando a parcela zera o restante
- Sucesso parcial: permanece na pré-conta, atualiza restante, toast `pt`
- Sucesso final: mesmo retorno de hoje para a mesa

Toque mínimo 44. Tokens `@erp/design-tokens`. Sem hex novo.

### 8.2 CRM drawer

Mostra já pago e falta pagar. Fechar comanda chama a Function com `splitMode: 'full'` e o toggle/forma já existentes. Sem as 4 opções nesta fatia. Toast de sucesso usa o restante: se a sessão fechou, mensagem atual; se ainda há outra comanda na mesa, mensagem atual de mesa segue aberta.

## 9. Errors

| Caso | Resultado |
|------|-----------|
| Sem auth | `unauthenticated` |
| Outro tenant / sem perm | `permission-denied` |
| Caixa fechado | `failed-precondition`, toast/alerta de caixa fechado |
| Sessão inexistente ou já `closed` | `failed-precondition` |
| `items` sem chave ou chave já paga | `invalid-argument` |
| `peopleCount` fora de 2–20 ou diferente do travado | `invalid-argument` |
| `customAmount` inválido ou acima do restante | `invalid-argument` |
| Rate limit uid+IP | `resource-exhausted`; UI não retenta em loop |
| Conflito de transação | `aborted`; UI pede para atualizar a pré-conta |
| NFC-e falha | Venda permanece; erro fiscal não volta para a UI de pagamento |

Mensagens na UI sem stack e sem PII.

## 10. Security

- Preço, taxa, restante e total da venda só no servidor. Client envia escolha, não o total.
- Rules: `sales` create pelo client exige `channel != 'table'` (PDV segue como hoje). Update/delete de sale de mesa pelo client recusado.
- Rules: client não altera `status` para `closed` em `tableSessions`, nem `amountPaid`, `paidItemKeys`, `saleIds`, `peopleSplitCount`, `peopleSharesPaid`, `saleId`, `closedAt`. `remainingSubtotal` só pode subir no client quando `orderIds` cresce; diminuir restante fica só na Function.
- `enterpriseId` do path = claim.
- Rate limit na Function por uid + IP.
- Testes da Function: tenant cruzado, caixa fechado, item já pago, custom acima do restante, segunda parcela concorrente.
- Suíte `@firebase/rules-unit-testing` continua FALTA no CI; esta fatia documenta o débito e não inventa a suíte inteira. Rules novas entram no arquivo canônico.

L1 desta fatia: venda de mesa deixa de ser client-trust. PDV e pedido de mesa com preço no client permanecem débito aberto, fora do escopo.

## 11. i18n

Chaves novas no app, exemplos `pt`:

- `tables.whatYouPay` = `O que você vai pagar`
- `tables.split.full` = `A conta toda`
- `tables.split.items` = `Escolher itens`
- `tables.split.people` = `Dividir por pessoa`
- `tables.split.custom` = `Um valor`
- `tables.amountPaid` = `Já pago`
- `tables.remaining` = `Falta pagar`
- `tables.registerPayment` = `Registrar pagamento`
- `tables.itemPaid` = `Pago`
- `tables.peopleCount` = `{count} pessoas`
- `tables.customAmount` = `Quanto entra agora?`

Equivalentes `en` / `es`. CRM: chaves de já pago / falta pagar no `common.json` dos 3 idiomas.

## 12. Testing

- `erp-core`: partes 1000 centavos / 3 pessoas; resto na última; custom com e sem taxa; item já pago recusado no helper de seleção; restante após parcial.
- Function (node test): caixa fechado; tenant cruzado; `full` fecha; `items` bloqueia chave; duas parciais somam `amountPaid`; última parcela fecha sessão e libera mesa; segunda sessão aberta mantém mesa ocupada.
- App: eslint `--max-warnings=0` e `tsc --noEmit` em `app/`.
- CRM: eslint + `tsc --noEmit` nos `.ts`/`.tsx` alterados.
- Smoke iOS: pré-conta com as 4 opções; parcial mantém mesa ocupada; última parcela libera; CRM fecha só o restante. Android: not-run se o aparelho não estiver disponível, registrado no ledger.

## 13. Acceptance

1. Pré-conta do app mostra as 4 opções com os textos do público.
2. Parcial gera venda no caixa e deixa a comanda aberta com falta pagar correto.
3. Item pago não pode ser marcado de novo.
4. Divisão de R$ 10,00 em 3 pessoas: 3,33 + 3,33 + 3,34, na ordem das confirmações.
5. Um valor acima do restante é recusado.
6. Toggle ligado aplica 10% proporcional em conta toda, itens e pessoas.
7. Última parcela fecha a sessão; mesa livre só sem outra comanda aberta.
8. CRM fechar comanda após parcial cobra só o restante.
9. Client não consegue criar sale `channel: 'table'` nem fechar a sessão direto no Firestore.
10. Caixa fechado impede o pagamento.

## 14. Surfaces and files (expected)

- `packages/erp-core/src/table-settlement.ts` + test + export em `index.ts`
- `packages/erp-core/src/tables.ts` — campos novos em `TableSession`
- `functions/table-settlement.js` + `functions/index.js` export
- `functions/__tests__/table-settlement.test.js`
- `firestore.rules`
- `app/src/api/tables.ts`, `app/src/app/pre-bill.tsx`, locales app
- `src/api/firestore/tables.ts`, `src/sections/pos/tables/table-session-drawer.tsx`, `src/sections/pos/tables/view/tables-management-view.tsx`, locales CRM
- Deploy Function: `firebase deploy --only functions:settleTableSessionPayment --project checkout-shop-b5bb3` quando o usuário pedir
- Rules: `firebase deploy --only firestore:rules --project checkout-shop-b5bb3` quando o usuário pedir
