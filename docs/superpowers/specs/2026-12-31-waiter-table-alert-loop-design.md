# Design: Loop de alerta de mesa no app do Garçom

**Date:** 2026-12-31
**Status:** Approved
**Repo paths:** `app/` (Expo)
**Approach:** Controlador único no layout autenticado (Approach 1)

## 1. Context

O cliente chama o garçom, pede a conta ou paga online. O ERP grava `pendingAlert` na mesa e envia FCM. No app, o layout autenticado mostra `AlertBanner` por 8 s e vibra uma vez com `STAFF_ALERT_VIBRATE_PATTERN`. Não há som in-app. O interruptor de Conta hoje só libera essa vibração. O card da mesa mostra `bell-outline` estático.

O CRM web já toca `/assets/sounds/bell.wav` em loop de 6 s no Kanban de pedidos online. Esse arquivo vive em `public/` do Vite. O app Expo não lê essa pasta.

O CRM usa Iconify Solar (`solar:bell-bing-*`) porque o web é React DOM. O app é React Native. A spec de paridade de 2026-12-30 travou `@expo/vector-icons` + `MaterialCommunityIcons` no kit `Icon`. Esta fatia mantém esse conjunto.

Decisões do usuário nesta fatia:

- Abrir a mesa silencia aquela mesa neste aparelho, mesmo sem Atendi. Voltar sem Atendi recomeça o loop. Outra mesa pendente mantém o loop.
- Som `bell.wav` na chegada e de novo a cada 6 s.
- Mute de Conta desliga só o som. Vibração continua.
- Login com alerta já pendente dispara o loop.
- Os três tipos (`waiter_call`, `bill_payment_table`, `bill_payment_online`) entram no loop.
- Loop só em primeiro plano. Segundo plano: notificação do sistema uma vez. Ao voltar, o loop recomeça se ainda houver alerta não aberto.
- Ícone: MaterialCommunityIcons `bell-outline`. Animação só no card da aba Mesas. Movimento: balanço esquerda/direita.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Som, vibração em pulsos e animação do sino no app Expo. Sem CRM, rules, Functions ou payload FCM. |
| Abordagem | Um controlador no layout autenticado. Cards só animam. |
| Tipos | Qualquer `pendingAlert` com `id`. |
| Não vista | Mesa com `pendingAlert` cujo `tableId` não é a tela `/table/[tableId]` montada agora. |
| Abrir mesa | Enquanto a tela da mesa está montada, aquela mesa não alimenta som nem vibração. Sair da tela devolve a mesa ao conjunto não visto se o alerta continuar. |
| Duas mesas | Abrir a mesa 1 não para o loop se a mesa 2 segue pendente. |
| Login | Snapshot inicial com alerta pendente liga o loop. Não fica quieto como a vibração atual do banner. |
| Som | Cópia de `public/assets/sounds/bell.wav` em `app/assets/sounds/bell.wav`. Toca já e a cada 6 s. Um player, não um por mesa. |
| Mute | `@waiter:soundEnabled` desliga só o som. Default ligado. |
| Vibração | Pulsos enquanto o loop estiver ligado, inclusive com mute. Repete `STAFF_ALERT_VIBRATE_PATTERN` a cada 2 s. `Vibration.cancel()` ao parar. iOS ignora o padrão e pulsa curto; o loop reenvia. |
| Primeiro plano | Loop só com `AppState` `active`. Background/inactive: para som e cancela vibração. |
| Segundo plano | Sem loop JS. Notificação do sistema (som padrão atual). Sem mudar `functions/table-alerts.js` nesta fatia. |
| Banner | Continua 8 s, toque abre a mesa, ✕ dispensa. Banner não vibra mais; o loop é o dono da vibração. |
| Animação | Só no card da aba Mesas. `bell-outline` balança em `rotate` enquanto aquela mesa tiver `pendingAlert`. Independente de som, mute e “vista”. Atendi zera o alerta e para o balanço. |
| Reduce Motion | Sistema pede menos movimento: sino estático, vermelho. |
| Ícones | Kit `Icon` + MaterialCommunityIcons. Sem Iconify, sem SF Symbols, sem migrar o app. |
| Áudio nativo | Pacote recomendado pelo SDK Expo desta versão. Confirmar com `npx @expo/agent-cli docs:search` na implementação. Install só via agent-cli. |
| Visual | Tokens CRM. Reanimated só `transform` / `opacity`. Toque ≥ 44 inalterado. |
| i18n | Sem chave nova obrigatória. Mute já existe em Conta. |
| Negócio | Não alterar Firestore, preço, caixa, Atendi ou regras de quem recebe o alerta. |

## 3. Goals

1. Com o app aberto, alerta de mesa não visto faz o aparelho tocar `bell.wav` a cada 6 s e vibrar em pulsos até não restar mesa pendente não vista.
2. Abrir a mesa silencia só essa mesa neste aparelho. Voltar sem Atendi recomeça. Outra mesa pendente mantém o loop.
3. Mute desliga só o som. O card da mesa balança o sino enquanto o alerta existir.
4. Segundo plano não tenta loop contínuo. Ao voltar ao app, o loop recomeça se ainda houver alerta não visto.

## 4. Non-goals

- Iconify Solar ou ícones padrão do sistema no app
- Loop de som/vibração com app em segundo plano ou tela bloqueada
- Som customizado no canal Android / APNs
- Animação do sino na aba Alertas, no menu ou no banner
- Mudança de FCM, `table-alerts.js`, rules ou contrato `pendingAlert`
- CRM web, Kanban, vitrine pública
- Alterar o tempo de 8 s do banner

## 5. Architecture

```
public/assets/sounds/bell.wav              fonte CRM (não lida pelo app)
app/assets/sounds/bell.wav                 cópia no bundle Expo
app/src/lib/table-alert-loop.ts            regra pura: loop ligado?
app/src/lib/table-alert-loop.test.ts       casos de mesa vista / duas mesas
app/src/hooks/use-table-alert-loop.ts      som, vibração, AppState, mute
app/src/app/(app)/_layout.tsx              assina mesas, passa rota, monta o hook
app/src/components/alert-banner.tsx        sem Vibration
app/src/components/table-card.tsx          sino animado
app/src/hooks/use-sound.ts                 mute já existente
```

| Unidade | Faz | Depende de |
|---------|-----|------------|
| `table-alert-loop` | Recebe lista `{ tableId, alertId }[]` e `viewedTableId`. Devolve `shouldRing`. Sem I/O. | nada de plataforma |
| `useTableAlertLoop` | Liga/desliga player e vibração. Lê mute e `AppState`. | áudio Expo, `Vibration`, `useSound` |
| `(app)/_layout` | Mantém badge, banner e detecção FCM/Firestore. Passa mesas e `tableId` da rota ao hook. | hook, subscribeTables |
| `AlertBanner` | Visual 8 s. Sem vibração. | tema, insets |
| `TableCard` | Balanço do sino se `pendingAlert`. | Reanimated, `Icon`, Reduce Motion |

`shouldRing` é verdadeiro quando existe pelo menos um `pendingAlert.id` ativo cujo `tableId` é diferente de `viewedTableId`. `viewedTableId` só vale na rota da mesa. Qualquer outra aba usa `viewedTableId = null`.

## 6. Components

**`table-alert-loop`**
- Entrada: mesas ativas com alerta, `viewedTableId`.
- Saída: `shouldRing: boolean`.
- Mesa inativa não entra. Alerta sem `id` não entra.

**`useTableAlertLoop`**
- `shouldRing && AppState === 'active'` liga o loop.
- Som: se `soundEnabled`, toca o WAV imediatamente e agenda 6 s. Mute no meio do loop para o player e não agenda o próximo toque. Religar o som com loop ainda ativo toca na hora.
- Vibração: dispara o padrão já, depois a cada 2 s, enquanto o loop estiver ligado. Mute não cancela vibração.
- Cleanup: para o timer, pausa o áudio, `Vibration.cancel()`.
- Falha de play: ignora e mantém vibração. Sem toast a cada 6 s.

**`TableCard`**
- `hasAlert`: renderiza `Icon` `alerts` (`bell-outline`) em `Animated.View`.
- Sequência: rotate `-12deg` → `12deg` → `0`, ciclo ~700 ms, loop enquanto `hasAlert`.
- `AccessibilityInfo.isReduceMotionEnabled` (ou equivalente do RN desta versão): sem animação.

**`AlertBanner`**
- Remove `Vibration.vibrate` do mount.
- Não lê mais a preferência de som. Mute não esconde o banner.

## 7. Data flow

1. Layout autenticado assina `subscribeTables`.
2. Deriva alertas `{ tableId, alertId }` das mesas `active`.
3. Lê a rota. Em `/table/[tableId]`, `viewedTableId` é o param. Fora dela, `null`.
4. `table-alert-loop` calcula `shouldRing`.
5. Hook aplica som/vibração conforme mute e `AppState`.
6. Firestore atualiza: Atendi remove `pendingAlert`. Sem alerta não visto, `shouldRing` fica falso e o cleanup para tudo.
7. App vai a background: hook trata como loop desligado. Volta a `active`: recalcula.
8. Logout ou `enterpriseId` vazio: unmount do layout autenticado dispara cleanup.
9. Nenhuma escrita nova no Firestore.

Banner e FCM em primeiro plano continuam como hoje para o aviso visual. O loop não espera o banner.

## 8. Error handling

- WAV ausente ou play rejeitado: vibração e animação seguem. Sem retry em loop apertado além do intervalo de 6 s.
- Vibração indisponível (Simulator, SO): som e animação seguem. Simulator não prova vibração.
- Preferência de som ilegível: default ligado, igual hoje.
- Reduce Motion indisponível: anima.
- Permissão de notificação recusada: loop in-app continua via Firestore, como o banner atual.

## 9. Testing

- Unidade `table-alert-loop.test.ts`:
  - zero alerta → `shouldRing` falso
  - um alerta, `viewedTableId` nulo → verdadeiro
  - um alerta, vendo essa mesa → falso
  - dois alertas, vendo uma mesa → verdadeiro
  - mesa inativa com alerta residual → falso
- iPhone físico: chamado; loop 6 s; abrir mesa; voltar sem Atendi; segunda mesa; mute; background e volta; Atendi em outro aparelho.
- Simulator: som + balanço. Vibração não conta como aceite.
- Reduce Motion ligado: sino parado.
- `app/`: ESLint `--max-warnings=0` e `tsc --noEmit`.

## 10. Done when

- App aberto, alerta não visto: `bell.wav` a cada 6 s e pulsos de vibração.
- Abrir a única mesa pendente: silêncio neste aparelho. Voltar sem Atendi: loop volta.
- Duas mesas: abrir uma não silencia.
- Mute: sem som, com vibração e sino balançando.
- Background: loop para. Volta: loop recomeça se ainda houver alerta não visto.
- Card Mesas: `bell-outline` balança até Atendi.
- Banner 8 s sem vibração própria.
- Login com alerta já pendente: loop liga.
- Ícones do app continuam MaterialCommunityIcons.
- CRM, FCM payload e rules inalterados.

## 11. Later slices (not this spec)

1. Som `bell.wav` no canal Android / notificação iOS.
2. Animação do sino na aba Alertas e no ícone do menu.
3. Migração de ícones do app para Solar ou SF Symbols, se o produto pedir.
