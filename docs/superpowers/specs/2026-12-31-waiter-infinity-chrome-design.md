# Design: Chrome infinity no app do Garçom (PDV, Mesa, menu)

**Date:** 2026-12-31
**Status:** Draft — aguardando revisão do usuário
**Repo paths:** `app/` (Expo)
**Approach:** Overlay animado com `useHideOnScroll` (Approach 1)

## 1. Context

O app do garçom já respeita safe area por aparelho. PDV mostra busca e “Ler código” numa faixa sólida. A tela Mesa/Comanda tem header sólido com voltar. O menu Mesa / Alerta / PDV / Conta é sólido e sempre visível.

Pedido: visual “infinity” — tela edge-to-edge, header some ao rolar, menu some ao descer e volta ao subir. Fatias seguintes (login, recuperação de senha, QR de autenticação) ficam fora desta spec.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Só visual do chrome no app. Sem login, QR, API, rules ou CRM. |
| PDV | Busca + Ler código em overlay translúcido. Somem ao rolar. Voltam só no topo da lista. |
| Mesa / Comanda | Header (voltar, nome, Atendi) em overlay translúcido. Some ao rolar. Volta só no topo. |
| Caixa fechado no PDV | Faixa some e volta junto com a busca. |
| Menu de abas | Translúcido. Some ao rolar para baixo. Volta ao rolar para cima. Vale em todas as abas. |
| Outras abas | Mesas, Alertas e Conta não ganham header extra. Só o menu usa hide-on-scroll. |
| Lista curta | Sem scroll: header e menu ficam visíveis. |
| Teclado no PDV | Busca permanece visível enquanto o teclado estiver aberto. |
| Toque | Chrome escondido não deixa faixa invisível capturando toque. |
| Voltar na Mesa | Acessível com o header visível. No meio da lista, o usuário rola ao topo para ver voltar. |
| Visual | Tokens CRM: `background.paper`, `spacing.unit`, `touch.min`. Sem paleta nova. Overlay usa `background.paper` translúcido. `expo-glass-effect` só se o overlay iOS aceitar o componente sem cor nova. |
| Safe area | Insets por aparelho. Chrome visível respeita status bar e home indicator. Lista pode ir até as bordas quando o chrome some. |
| Abordagem | Overlay absoluto + animação. Header/menu não empurram o layout ao sumir. |

## 3. Goals

1. PDV e Mesa/Comanda parecem tela cheia: conteúdo sobe sob a status bar, chrome translúcido.
2. Busca do PDV e header da Mesa somem ao rolar e voltam só no topo.
3. Menu de abas some ao descer e volta ao subir, sem perder toque ≥ 44.
4. Light/dark e safe area de iPhone e Android continuam corretos.

## 4. Non-goals

- Tela de login e “Esqueci minha senha”
- Recuperação de senha em tela separada
- QR de autenticação do garçom no CRM `/dashboard/team/list`
- Header hide-on-scroll em Mesas, Alertas ou Conta
- Esconder o menu só no topo (o menu volta ao rolar para cima)
- Mudança de regras de caixa, pedido, venda ou permissão

## 5. Architecture

```
app/src/hooks/use-hide-on-scroll.ts   regras de visibilidade
app/src/app/(app)/_layout.tsx         menu de abas overlay + hide ao descer
app/src/app/(app)/pos.tsx             overlay busca/scan + hide só no topo
app/src/app/(app)/table/[tableId].tsx overlay voltar + hide só no topo
```

`useHideOnScroll` recebe o offset e o modo:

- `mode: 'top'` — visível somente se `scrollY` estiver perto de 0 (limiar: `spacing.unit`).
- `mode: 'direction'` — esconde quando o delta é para baixo além do limiar; mostra quando o delta é para cima.

PDV e Mesa usam `top`. O layout de abas usa `direction`. Cada tela de aba encaminha o scroll da sua lista para o layout (contexto ou callback). Sem lista rolável, o menu permanece visível.

Listas ganham `paddingTop` igual à altura do overlay enquanto ele existe no fluxo de medida, para o primeiro item não nascer atrás do chrome. Com overlay oculto, o padding superior da lista acompanha a safe area.

## 6. Components

**`useHideOnScroll`**
- Entrada: `scrollY`, `mode`, teclado aberto (PDV).
- Saída: `visible` boolean.
- Sem I/O, sem Firebase.

**Overlay PDV**
- CashBanner + linha busca/scan.
- `position: 'absolute'`, fundo translúcido `background.paper`.
- `pointerEvents` none quando oculto.

**Overlay Mesa**
- Voltar, título, área, Atendi.
- Mesmas regras de overlay e toque.

**Tab bar**
- Continua `height = unit * 7 + insets.bottom`.
- Translúcida. Animação de `translateY` para fora da tela ao esconder.
- Não usar `display: 'none'` no hide-on-scroll (a tela Success já esconde o menu por rota).

## 7. Data flow

1. Lista dispara `onScroll` com `contentOffset.y`.
2. Tela PDV/Mesa atualiza o hook `top` e anima o overlay.
3. Tela de aba notifica o layout; o layout atualiza o hook `direction` e anima o menu.
4. Teclado aberto no PDV força overlay visível.
5. Nenhuma escrita em Firestore. Caixa fechado e erros seguem o fluxo atual.

## 8. Error handling

- Falha de lista/caixa: mesmos avisos de hoje.
- Animação não bloqueia ação de negócio.
- Chrome oculto: toque na lista e nos cards permanece ativo.

## 9. Testing

- iPhone 17 Pro Max Simulator: PDV scroll, Mesa scroll, quatro abas, light/dark.
- Confirmar busca e header da Mesa voltam só no topo.
- Confirmar menu some ao descer e volta ao subir.
- Confirmar conteúdo não fica atrás da status bar nem do home indicator com chrome visível.
- Android: mesmo contrato de insets quando houver emulador.
- `app/`: ESLint `--max-warnings=0` e `tsc --noEmit`.

## 10. Done when

- PDV: busca some ao rolar e volta só no topo.
- Mesa: header some ao rolar e volta só no topo.
- Menu: some ao descer, volta ao subir, translúcido.
- Edge-to-edge com safe area correta.
- Login, senha e QR inalterados.

## 11. Later slices (not this spec)

1. Login: “Esqueci minha senha” abaixo do campo senha, tela separada de recuperação.
2. QR de autenticação do garçom gerado em `/dashboard/team/list`, lido no app.
