# Design: QR de autenticação do garçom

**Date:** 2026-12-31
**Status:** Approved
**Repo paths:** `src/` (CRM), `app/` (Expo), `functions/`, `firestore.rules`
**Approach:** Crachá HMAC assinado no servidor (Approach 1)

## 1. Context

O login do app do garçom é e-mail e senha, com recuperação por link. A lista de equipe em `/dashboard/team/list` convida colaborador com senha temporária. Não existe QR de autenticação.

O PDV do app já lê código de barras e QR em câmera de tela cheia (`/pos-scan`). O CRM já desenha QR com `qrcode.react` e já entra com `signInWithCustomToken` na troca de usuário. O app ainda não chama custom token.

O operador padrão **não** recebe `tables`. Só entra no app do garçom quem passa em `canAccessWaiterApp`: admin, gestor, ou operador com `tables` nas permissões efetivas.

Decisões do usuário nesta fatia:

- Ler o QR entra direto na conta daquele colaborador, sem senha no celular.
- O QR é permanente, como crachá, até o gestor regenerar ou revogar.
- Só quem já entra no app do garçom recebe QR.
- E-mail e senha continuam no login. O QR é atalho.
- Vários celulares podem ficar logados com o mesmo crachá.
- Regenerar ou revogar invalida só o QR antigo. Sessão já aberta continua até o logout.
- Diálogo na linha: ver, gerar, regenerar e revogar. Sem impressão.
- **Entrar com QR** abaixo de Entrar. Câmera em tela cheia, no padrão do PDV.
- O QR só nasce quando o gestor abre o diálogo e gera.
- Sem acesso ao app do garçom, o QR para de autenticar na hora.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | QR de login do garçom: CRM gera, app lê, Function troca por sessão. |
| Abordagem | Payload HMAC-SHA256. Sem senha, sem token e sem segredo no QR ou no Firestore. |
| Quem recebe | `canAccessWaiterApp(role, permissions)` e membro `active !== false`. |
| Quem gera | `platformAdmin`, ou admin/gestor da mesma loja. Mesma guarda de `inviteMember`. |
| Primeira geração | Só no diálogo, botão **Gerar**. Sem geração automática no convite ou na listagem. |
| Validade | Permanente até regenerar, revogar, perder `tables`, ficar inativo ou ser excluído. |
| Regenerar | Sobe `version`. QR antigo falha. Sessões abertas permanecem. |
| Revogar | `revoked: true`. QR falha. Sessões abertas permanecem. Novo **Gerar** cria versão seguinte. |
| Perda de acesso | Troca recusa na hora. Sessão já aberta segue o bloqueio atual do app. |
| Sessões | Sem limite de aparelhos. Sem kick no login por QR. |
| Senha | Login por e-mail e senha permanece. Recuperação permanece. |
| CRM | Item **QR do app** no menu da linha. Diálogo com QR na tela. Sem imprimir, sem baixar. |
| App | Botão **Entrar com QR**. Rota `/login-qr-scan` em `fullScreenModal`. Só tipo `qr`. |
| Câmera | Permissão no primeiro uso, igual ao PDV. Recusa: volta ao login. Sem microfone. |
| Coleção | `enterprises/{enterpriseId}/waiterLoginQr/{uid}`. Client sem leitura e sem escrita. |
| Rate limit | Troca pública: 20 tentativas por IP a cada 10 minutos. Estouro: `resource-exhausted`. Sem retry em loop. |
| Segredo | `WAITER_LOGIN_QR_HMAC_SECRET` só no ambiente das Functions. Ausente: Functions falham fechado. |
| i18n | App `pt`/`en`/`es`. CRM `src/locales/langs/{pt,en,es}/common.json`. |
| Visual | CRM: diálogo Minimals + `QRCodeSVG`. App: kit e tokens. Toque ≥ 44. Espaço múltiplo de 8. |

## 3. Goals

1. Gestor gera, reabre, regenera e revoga o crachá na lista de equipe.
2. Garçom toca **Entrar com QR**, lê o crachá e entra na conta daquele colaborador.
3. QR antigo, revogado ou de quem perdeu o salão não autentica.
4. Login por senha continua igual.

## 4. Non-goals

- Imprimir ou baixar crachá
- Derrubar sessões ao regenerar ou revogar
- Login só por QR
- Digitar o payload na mão
- QR de mesa, vitrine ou fidelidade
- FCM, caixa, preço ou pedido
- Mudar persistência Auth, claims ou o fluxo de senha temporária
- `platformAdmin` sem loja operar o app do garçom

## 5. Architecture

```
src/sections/team/view/team-list-view.tsx     menu + diálogo
src/sections/team/waiter-login-qr-dialog.tsx  QR, gerar, regenerar, revogar
src/api/firestore/platform.ts                 callables autenticados
functions/auth/waiter-login-qr.js             HMAC, estado, troca, rate limit
functions/index.js                            exporta as quatro callables
firestore.rules                               waiterLoginQr e rate limit: deny client
app/src/app/login.tsx                         botão Entrar com QR
app/src/app/login-qr-scan.tsx                 câmera tela cheia
app/src/auth/session.tsx                      signInWithCustomToken
app/src/lib/waiter-login-qr.ts                parse do payload
```

Payload do QR, texto único:

```
W1.<enterpriseId>.<uid>.<version>.<hmacBase64Url>
```

`version` é inteiro ≥ 1, sem zeros à esquerda. HMAC-SHA256 cobre exatamente `W1.<enterpriseId>.<uid>.<version>` com o secret. O digest vai em Base64URL sem padding. Comparação em tempo constante. `enterpriseId` e `uid` não podem conter `.`. O app só aceita string que case com esse formato e tipo `qr`. Outro código mostra erro e a câmera segue.

Documento `waiterLoginQr/{uid}`:

| Campo | Tipo |
|-------|------|
| `enterpriseId` | string, igual ao path |
| `uid` | string, igual ao id |
| `version` | number |
| `revoked` | boolean |
| `generatedAt` | string ISO |
| `generatedBy` | uid de quem gerou ou regenerou |
| `updatedAt` | string ISO |

Sem campo de payload, senha ou token. A Function remonta o payload na hora de mostrar ou trocar.

Callables:

| Nome | Auth | Função |
|------|------|--------|
| `generateWaiterLoginQr` | `platformAdmin` ou admin/gestor da loja | Cria versão 1, ou após revogar sobe a versão e limpa `revoked`. Se já ativo, devolve o payload atual. |
| `getWaiterLoginQr` | idem | `{ exists: false }` se nunca gerado ou revogado. Senão `{ exists: true, payload }`. |
| `revokeWaiterLoginQr` | idem | Marca `revoked`. Sem documento: no-op de sucesso. |
| `exchangeWaiterLoginQr` | nenhuma | Valida payload, estado, membro e `canAccessWaiterApp`. Devolve `{ customToken }`. |

`enterpriseId` das callables autenticadas vem do argumento e é confrontado com a claim, igual às outras Functions de equipe. Caller permitido: `platformAdmin`, ou `enterpriseId` da claim com role `admin` ou `gestor`. A troca pública lê `enterpriseId` só do payload assinado.

Regenerar autenticado: `generateWaiterLoginQr` com `rotate: true` sobe a versão mesmo se já ativo. Se ainda não houver documento, `rotate: true` cria a versão 1.

Rate limit da troca: coleção server-only `waiterLoginQrRateLimits/{id}`, mesmo padrão de janela de `publicCallableRateLimits`. Client deny.

Rules: `match` explícito `allow read, write: if false` em `enterprises/{enterpriseId}/waiterLoginQr/{uid}` e em `waiterLoginQrRateLimits/{id}`. Default deny no fim do arquivo permanece.

## 6. Components

**Lista de equipe**

No `CustomPopover` da linha, **QR do app** só se `canAccessWaiterApp(row.role, row.permissions)` e `row.active`. Operador sem `tables` não vê o item. Membro inativo não vê o item.

**Diálogo**

Título com o nome do colaborador. Ao abrir, chama `getWaiterLoginQr`.

- Sem crachá ativo: texto e botão **Gerar**.
- Com crachá: `QRCodeSVG` size 184, **Regenerar** e **Revogar**.
- Regenerar e revogar passam por `ConfirmDialog`.
- Loading no botão em voo. Erro: `toast` com `getFirebaseErrorMessage`.
- Sem impressão, sem copiar payload, sem download.

**Login do app**

Ordem no `Card`: logo, título, e-mail, senha, **Esqueci minha senha**, alerta, **Entrar**, **Entrar com QR**.

**Entrar com QR** é `Button` `variant="outlined"` do kit, abaixo de Entrar. Toque abre `/login-qr-scan`. Sem sessão prévia.

**Câmera `/login-qr-scan`**

`fullScreenModal` no stack raiz, como `/pos-scan`. Sem `SheetAuthGate` de salão: a tela é pré-login. Reusar o padrão visual da câmera do PDV (permissão, overlay, fechar). Sem lista de carrinho e sem digitação manual. Leitura só `qr`.

Sucesso: `exchangeWaiterLoginQr` → `signInWithCustomToken` → o `SessionProvider` resolve claims e membro como no login por senha → `/(app)` ou `/blocked`.

Usuário já autenticado que abre `/login-qr-scan` segue o redirect atual do login.

## 7. Data flow

1. Gestor abre **QR do app**. App CRM pede `getWaiterLoginQr`.
2. Se não existe, gestor toca **Gerar**. Function grava versão 1 e devolve payload. Diálogo desenha o QR.
3. Garçom toca **Entrar com QR**, autoriza câmera, lê o código.
4. App valida o formato. Chama `exchangeWaiterLoginQr({ payload })`.
5. Function confere rate limit, HMAC, documento, `revoked === false`, `version` igual, membro ativo e `canAccessWaiterApp`.
6. Function cria custom token do `uid`. App entra. Câmera fecha.
7. Regenerar: confirmação, `rotate: true`, diálogo mostra o QR novo. Foto antiga falha na troca.
8. Revogar: confirmação, QR some do diálogo, estado volta a **Gerar**.

Nenhum custom token, payload ou secret em log, toast ou AsyncStorage. A sessão Firebase continua no adapter SecureStore já usado pelo app.

## 8. Error handling

| Caso | Comportamento |
|------|----------------|
| Sem permissão de câmera | Texto de recusa e voltar ao login. Senha continua. |
| QR de outro tipo ou formato inválido | Alerta na câmera. Câmera segue. Sem chamar a Function. |
| HMAC, versão, revogado, membro inativo, sem `tables`, uid inexistente | Mesma mensagem genérica `login.qrInvalid`. Sem enumerar causa. Câmera segue. |
| Rate limit | `login.error.tooManyRequests`. Sem retry automático. |
| Rede ou Function fora | `login.qrFailed`. Sem stack. |
| Secret HMAC ausente no servidor | Troca e geração falham. Mensagem genérica. |
| Generate/get/revoke sem papel | `permission-denied`. Toast no CRM. |
| Colaborador sem acesso ao salão | Item **QR do app** oculto. Generate recusa. |
| Troca em andamento | Câmera ignora novas leituras até a Promise terminar. |
| Custom token ok e membro bloqueado depois | Tela `/blocked` atual. |

## 9. i18n

App, chaves novas:

| Chave | pt |
|-------|----|
| `login.qrSubmit` | Entrar com QR |
| `login.qrTitle` | Ler QR de acesso |
| `login.qrHint` | Aponte a câmera para o QR gerado na lista de equipe. |
| `login.qrClose` | Fechar |
| `login.qrInvalid` | QR inválido ou sem acesso. |
| `login.qrFailed` | Não foi possível entrar com o QR. |
| `login.qrPermission` | Precisamos da câmera para ler o QR. |
| `login.qrPermissionDenied` | Sem câmera, entre com e-mail e senha. |

CRM, chaves novas em `common.json`: `team.qr.menu`, `team.qr.title`, `team.qr.generate`, `team.qr.regenerate`, `team.qr.revoke`, `team.qr.empty`, `team.qr.confirmRegenerate`, `team.qr.confirmRevoke`, `team.qr.denied`.

Equivalentes em `en` e `es`. Textos já hardcoded da lista de equipe podem permanecer; as strings novas desta fatia entram traduzidas.

## 10. Testing

- Helpers puros de payload, HMAC e `canAccessWaiterApp` na troca: testes em `functions/` e, no app, parse do payload com Vitest.
- Casos da Function: assinatura boa, HMAC adulterado, versão velha, revogado, sem `tables`, membro inativo, outro `enterpriseId` no payload, rate limit, secret ausente, caller operador em generate.
- Rules: client autenticado da mesma loja não lê nem escreve `waiterLoginQr`. Sem suíte emulator no CI hoje: verificação manual ou `not-run`, nunca PASS falso.
- App: `npx eslint --fix` + `--max-warnings=0` nos `.ts`/`.tsx` do app e `npx tsc --noEmit`.
- Raiz: `./node_modules/.bin/eslint --fix` + `--max-warnings=0` nos arquivos CRM alterados e `./node_modules/.bin/tsc --noEmit`.
- Deploy de rules só deste repo, quando a implementação alterar `firestore.rules`: `firebase deploy --only firestore:rules --project checkout-shop-b5bb3`. Secret HMAC configurado no ambiente das Functions antes do smoke real.
- Simulator iPhone 17 Pro Max:
  - Login mostra **Entrar com QR** abaixo de Entrar.
  - Toque abre câmera em tela cheia.
  - Fechar volta ao login. Senha continua.
  - Light e dark.
  - Leitura real: só com crachá gerado no CRM de teste; senão `not-run`.
  - Regenerar e recusar QR antigo: mesmo critério.
- Android: mesmo contrato quando houver emulador; senão `not-run`.
- Câmera no Simulator pode não ler QR físico: `not-run` honesto se a lente não entregar o código.

## 11. Done when

- Lista de equipe gera, mostra, regenera e revoga o QR só para quem entra no app do garçom.
- App entra com o QR válido, sem senha, e recusa QR antigo, revogado ou sem acesso ao salão.
- Login por e-mail e senha e recuperação permanecem.
- Client não lê `waiterLoginQr`. Secret fora do git.
- i18n `pt` / `en` / `es` das chaves novas.
- ESLint e TypeScript com zero erros e zero warnings nas superfícies tocadas.

## 12. Later slices (not this spec)

1. Impressão ou download do crachá.
2. Encerrar sessões ao revogar o QR.
