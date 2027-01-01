# Design: Identificação livre/ocupada no card de mesa

**Date:** 2027-01-01
**Status:** Approved in conversation; waiting for written-spec review
**Repo paths:** `app/` (Expo)
**Depends on:** `docs/superpowers/specs/2027-01-01-waiter-usability-contrast-design.md` (commit `7a72496`)

## 1. Context

A fatia de usabilidade e contraste deixou cards livres e ocupados com a mesma borda quieta. Só a chamada pendente destacava `error` e sino. O garçom precisa voltar a ler o status da mesa no grid, no mesmo layout do card.

Decisões travadas nesta conversa:

- Manter o layout atual do card: ícone, número, área, caixa de total, sino.
- Restaurar cores de status: verde = livre, amarelo = ocupada, vermelho = chamada.
- Manter o ganho de contraste da fatia anterior: `R$ 0,00` em `text.secondary`; valor `> 0` em `text.primary`.
- Sem texto novo Livre / Ocupada no card.
- Tokens CRM. Sem hex novo.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Só pintura e helper do card de mesa. Sem API, rules, Functions, rotas ou pacote novo. |
| Arquivos | `app/src/components/table-card.tsx`, `app/src/lib/table-card-visual.ts`, `app/src/lib/table-card-visual.test.ts`. |
| Layout | Igual ao card atual. Sem chip, sem label de status, sem mudança de altura ou padding. |
| Livre | Borda `success.light`. Ícone `success.main`. Caixa do ícone `success.lighter`. Caixa do total `background.neutral`. |
| Ocupada | Borda `warning.light`. Ícone `warning.main`. Caixa do ícone `warning.lighter`. Caixa do total `warning.lighter`. |
| Chamada | Borda `error.light`. Sino `error.main` com a animação atual. Caixa do ícone `error.lighter`. Prioridade sobre livre/ocupada. Caixa do total mantém a regra de ocupação (ocupada com chamada usa `warning.lighter`). |
| Total | `tableTotal > 0` → `text.primary`. Senão `text.secondary`. Sem `text.disabled`. Sem `warning.darker`. |
| Ocupação | `status === 'occupied'` ou `openSessionsCount > 0`, igual ao card anterior. |
| Helper | `resolveTableCardVisual` passa a devolver `statusKind: 'free' \| 'occupied' \| 'alert'`. `borderKind` e `iconKind` seguem esse status. Chamada vence. |
| Outras telas | Alertas, PDV e Abrir comanda permanecem como em `7a72496`. |
| i18n | Sem chave nova. |
| Nativo | Sem `app.json`, `ios/`, `android/`, sem `prebuild --clean`. |

## 3. Goals

1. No grid de Mesas, livre, ocupada e chamada se distinguem pela cor da borda, do ícone e da caixa do ícone.
2. O layout do card permanece o mesmo.
3. `R$ 0,00` continua legível em `text.secondary` nos dois temas.
4. Chamada pendente continua com borda `error` e sino.

## 4. Non-goals

- Texto Livre / Ocupada no card
- AppModal, Pedido enviado, glass, push
- Fechamento de conta com o fluxo do CRM público (`A conta toda` / `Escolher itens` / `Dividir por pessoa` / `Um valor`)
- Mudança de regras de caixa, pedido, sessão ou `pendingAlert`
- Commit sem pedido do usuário

## 5. Architecture

```
app/src/lib/table-card-visual.ts       statusKind free | occupied | alert
app/src/lib/table-card-visual.test.ts  casos livre, ocupada, chamada, sessões abertas
app/src/components/table-card.tsx      pinta tokens a partir do helper
```

`TableCard` continua recebendo `table`, `openSessionsCount`, `tableTotal` e `onPress`. A tela Mesas não muda a origem dos dados.

## 6. Components

**Helper**

- `hasAlert = Boolean(pendingAlertId)` (id em branco continua sem alerta)
- `isOccupied = status === 'occupied' || openSessionsCount > 0`
- `statusKind = hasAlert ? 'alert' : isOccupied ? 'occupied' : 'free'`
- `borderKind` e `iconKind` iguais a `statusKind`
- `totalKind = tableTotal > 0 ? 'amount' : 'empty'`

**`TableCard`**

- Livre: `success.light` / `success.main` / `success.lighter`
- Ocupada: `warning.light` / `warning.main` / `warning.lighter`
- Chamada: `error.light` / `error.main` / `error.lighter` + `TableAlertBell`
- Total: `amount` → `text.primary`; `empty` → `text.secondary`
- Fundo da caixa de total: ocupada `warning.lighter`; livre `background.neutral`
- Borda da caixa de total: `error.light` só com chamada, como hoje

## 7. Data flow

1. Mesas assina mesas e sessões; `TableCard` só pinta.
2. Nenhuma escrita nova no Firestore.

## 8. Error handling

Esta fatia não altera falha de rede, dismiss de alerta nem abertura de mesa.

## 9. Testing

- Vitest: livre `free`; ocupada `occupied` com total `amount`; sessões abertas com status `available` → `occupied`; chamada → `alert`; id em branco → sem alerta.
- `app/`: ESLint `--max-warnings=0` e `tsc --noEmit`.
- Smoke iPhone 17 Pro Max, dark e light: mesa livre verde, ocupada amarela, chamada vermelha com sino; `R$ 0,00` legível; valor ocupado em texto principal.
- Android: `not-run` se não houver emulator.
- Rebuild nativo: desnecessário.

## 10. Done when

- Cards livres com borda/ícone verdes.
- Cards ocupados com borda/ícone amarelos.
- Chamada com borda `error` e sino.
- Layout do card igual ao atual.
- `R$ 0,00` em `text.secondary`; valor `> 0` em `text.primary`.
- Sem hex fora dos tokens. Sem mudança nativa.

## 11. Later slices (not this spec)

1. Fechamento de conta no app com o fluxo do CRM público
2. AppModal e troca de `Alert.alert`
3. Pedido enviado em meia tela
4. Glass na tab bar; Mesa 01 sem barra dupla
5. Push nativo de Chamar garçom
6. Rebuild nativo quando alguma fatia alterar módulo nativo
