# Design: Usabilidade e contraste no app do Garçom

**Date:** 2027-01-01
**Status:** Approved
**Repo paths:** `app/` (Expo)
**Approach:** Polimento cirúrgico nas telas e no kit atuais, só com tokens CRM (Approach 1)

## 1. Context

O pedido original misturava cinco fatias: modal global, glass/FAB, push nativo, usabilidade/contraste e guardrails CNG. Esta spec cobre só usabilidade e contraste.

O app já usa `@erp/design-tokens` e o kit `app/src/components/ui`. Cards de mesa pintam borda verde/amarela/vermelha conforme livre, ocupada ou chamada. Totais `R$ 0,00` usam `text.disabled`. No tema dark, total ocupado usa `warning.darker`, com contraste baixo sobre o card. A aba Alertas corta o título em uma linha. Abrir comanda já envolve o formulário com `KeyboardAvoidingView`. Steppers do PDV e o `+` do cardápio já medem `tokens.touch.min` (44).

Decisões travadas nesta conversa:

- Fatia: usabilidade e contraste.
- Cores: tokens CRM. Sem hex novo (`#A0A0A0`, `#22C55E`, branco 0.08, foco verde).
- Card de mesa: borda quieta em livre e ocupada; chamada pendente é o único estado com borda forte e sino.
- Chamada pendente: tokens `error`, iguais à aba Alertas.
- Engrenagem flutuante vista no simulador: overlay do Expo Dev Client. Esta fatia não cria FAB nem padding extra para esse overlay.
- Toque: `tokens.touch.min` (44) em iOS e Android.
- Foco do input: `text.primary`, como a spec de paridade de 2026-12-30.
- Confirmar de Abrir comanda: `primary`, não `success`.

Fatias seguintes (fora desta spec): AppModal e `Alert.alert`, Pedido enviado em meia tela, glass na tab bar, esconder menu em Mesa 01, push de Chamar garçom, prebuild e rebuild nativo.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Só visual e toque nas telas Mesas, Alertas, PDV (carrinho) e Abrir comanda. Sem API, rules, Functions, rotas ou pacote novo. |
| Abordagem | Editar `table-card.tsx`, `alerts.tsx`, `pos.tsx` e, se o estado desabilitado do Confirmar estiver errado, `open-comanda.tsx`. Kit `TextField` e `Button` permanecem. |
| Tokens | `useTheme()` / `@erp/design-tokens`. Sem paleta paralela. |
| Card livre | Borda `hexAlpha(grey.500, recipes.input.borderAlpha)`. Ícone e caixa do ícone em `text.secondary` / `background.neutral`. Total `R$ 0,00` em `text.secondary`. |
| Card ocupado | Mesma borda quieta do livre. Sem warning na borda. Total com valor `> 0` em `text.primary`. Contagem de comandas em `text.secondary`. Fundo do total: `background.neutral`. |
| Card em chamada | Borda `error.light`, sino `error.main` com a animação atual, caixa do ícone `error.lighter`. Total segue a regra de ocupado (`text.primary` se `> 0`, senão `text.secondary`). |
| Ícone da mesa | Livre e ocupada: `text.secondary`. Chamada: `error.main`. Sem verde/amarelo de status na borda. |
| Alertas | Título e corpo com `numberOfLines={2}`. Botão Atendi com `minWidth` de `tokens.spacing.unit * 12` (96) e alinhamento vertical no centro da linha. Toque do `Button` continua `minTouch` 44. |
| PDV steppers | Manter 44×44. Fundo `background.paper`, borda `hexAlpha(grey.500, recipes.input.borderAlpha)`, ícone `text.primary`. |
| Cardápio `+` | Sem mudança de layout. Já é 44×44. Sem padding extra para Dev Client. |
| Abrir comanda | Manter `KeyboardAvoidingView` (`padding` no iOS, `height` no Android). Foco do `TextField` permanece `text.primary`. Confirmar usa `Button` `primary`. Opacidade reduzida só quando `disabled` ou `loading`, via `tokens.color.action.disabledOpacity`. |
| i18n | Sem chave nova. Copy atual permanece. |
| Nativo | Sem alteração em `app.json`, `ios/` ou `android/`. Sem `prebuild --clean`. |

## 3. Goals

1. No grid de Mesas, livre e ocupada compartilham a mesma borda quieta; só a mesa em chamada destaca borda `error` e sino.
2. `R$ 0,00` usa `text.secondary` nos dois temas, com contraste de leitura melhor que `text.disabled`.
3. Na aba Alertas, o título da chamada cabe em até duas linhas e o Atendi fica com largura mínima estável, alinhado ao card.
4. No carrinho do PDV, `−` / `+` têm superfície e ícone mais contrastados, ainda com toque 44.
5. Abrir comanda confirma com `primary` em opacidade cheia quando o formulário está válido; o teclado continua afastando os campos.

## 4. Non-goals

- Substituir `Alert.alert` por `AppModal`
- Transformar Pedido enviado em modal de meia tela
- `expo-glass-effect`, `expo-blur`, FAB de vidro ou menu pílula
- Esconder a tab bar em `/table/[tableId]`
- Push, permissões, payload FCM ou badge além do fluxo atual
- Padding 96 ou folga extra para overlay do Dev Client
- Subir toque para 48
- Mudar regras de caixa, pedido, sessão ou `pendingAlert`
- Instalar pacotes ou skills
- Commit sem pedido do usuário

## 5. Architecture

```
app/src/components/table-card.tsx     estados visuais do card
app/src/app/(app)/alerts.tsx          título em 2 linhas + Atendi
app/src/app/(app)/pos.tsx             contraste dos steppers
app/src/app/open-comanda.tsx          só se Confirmar/disabled divergir
```

`TableCard` continua recebendo `table`, `openSessionsCount`, `tableTotal` e `onPress`. A tela Mesas não muda a origem dos dados.

Não há componente novo. `hexAlpha` já existe em `app/src/lib/color-alpha.ts`.

## 6. Components

**`TableCard`**

- `hasAlert = Boolean(table.pendingAlert?.id)`
- `isOccupied = table.status === 'occupied' || openSessionsCount > 0`
- Borda: `hasAlert ? color.error.light : hexAlpha(color.grey['500'], recipes.input.borderAlpha)`
- Sino: só com `hasAlert`, mesmo `TableAlertBell` e Reduce Motion
- Total: `tableTotal > 0 ? color.text.primary : color.text.secondary`
- Área e linha de comandas: `color.text.secondary`
- Ocupação continua visível pelo valor, pela contagem de comandas e pelo fundo `background.neutral` da caixa de total. A borda deixa de carregar status livre/ocupada.

**Alertas**

- Título `copy.title`: `numberOfLines={2}`
- Corpo: permanece `numberOfLines={2}`
- Coluna do Atendi: `justifyContent: 'center'`, botão com `minWidth: tokens.spacing.unit * 12`
- Toque na linha continua abrindo a mesa. Atendi continua chamando `dismissTablePendingAlert`.

**PDV**

- `qtyBtn`: `width`/`height`/`minWidth`/`minHeight` = `tokens.touch.min`
- Superfície: `background.paper` + borda `hexAlpha(color.grey['500'], recipes.input.borderAlpha)`
- Ícones `minus` / `plus`: `color.text.primary`
- Sem mudança em quantidade, preço ou checkout

**Abrir comanda**

- `TextField` focado: borda `color.text.primary` (já é o kit)
- Confirmar: `Button` contained `primary`, texto `primary.contrastText`, peso bold do kit
- `disabled` verdadeiro quando opening, caixa fechada, mesa ausente, nome vazio ou telefone incompleto
- `KeyboardAvoidingView` já presente; esta fatia só confirma que o wrap cobre o formulário

**Cardápio**

- Fora do diff, salvo regressão de toque. O `+` já usa `tokens.touch.min`.

## 7. Data flow

1. Mesas assina mesas e sessões; `TableCard` só pinta.
2. Alertas assina mesas com `pendingAlert`; Atendi grava o dismiss atual.
3. PDV altera quantidade só no estado local do carrinho.
4. Abrir comanda chama `openNewTableSession` como hoje.
5. Nenhuma escrita nova no Firestore.

## 8. Error handling

- Falha de Atendi: mesmo `mapWriteError` atual. `Alert.alert` permanece nesta fatia.
- Caixa fechado e validação de Abrir comanda: mesmos retornos atuais.
- Contraste e layout não engolem erro de rede.

## 9. Testing

- Simulador iPhone 17 Pro Max já em uso: Mesas dark e light; mesa livre, ocupada e Mesa 01 em chamada.
- Conferir `R$ 0,00` legível no dark.
- Alertas: título longo em duas linhas; Atendi alinhado; toque Atendi dispensa o alerta.
- PDV: steppers 44×44, contraste do `−`/`+` no dark.
- Abrir comanda: foco do campo, teclado iOS, Confirmar ativo vs desabilitado.
- `app/`: ESLint `--max-warnings=0` e `tsc --noEmit`.
- Rebuild nativo: desnecessário nesta fatia (só JS/TS). Expo Go continua incompatível com o dev client atual; smoke nativo usa o client já instalado.

## 10. Done when

- Cards livres e ocupados sem borda verde/amarela.
- Chamada pendente com borda `error` e sino.
- `R$ 0,00` em `text.secondary`.
- Alertas com título em até 2 linhas e Atendi com largura mínima.
- Steppers do PDV com superfície contrastada e toque 44.
- Abrir comanda: Confirmar `primary` em opacidade cheia quando habilitado; teclado não cobre os campos.
- Sem hex fora dos tokens. Sem mudança nativa.

## 11. Later slices (not this spec)

1. AppModal e troca de `Alert.alert`
2. Pedido enviado em meia tela, sem empilhar navegação
3. Glass na tab bar só nas abas de topo; Mesa 01 sem barra dupla
4. Push nativo de Chamar garçom, permissões e deep link
5. Rebuild `npx expo run:ios` / `npx expo run:android` quando alguma fatia alterar módulo nativo
