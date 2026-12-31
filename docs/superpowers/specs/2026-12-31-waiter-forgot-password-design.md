# Design: Recuperação de senha no app do Garçom

**Date:** 2026-12-31
**Status:** Approved
**Repo paths:** `app/` (Expo)
**Approach:** Rota de tela cheia `/forgot-password` no mesmo visual do login (Approach A)

## 1. Context

O login do app já dispara `sendPasswordResetEmail` na própria tela. O link fica **entre** e-mail e senha, com o texto `login.forgotPassword` (“Esqueceu a senha?”). Não existe rota de recuperação.

A fatia seguinte da spec de chrome infinity pede: **Esqueci minha senha** abaixo do campo senha, e uma tela separada de recuperação. O QR de autenticação fica para depois.

Decisões do usuário nesta fatia:

- Recuperação informa o e-mail e envia o link do Firebase. A nova senha é definida fora do app.
- Depois do envio, o garçom permanece na tela de recuperação, com a mensagem de sucesso e o botão de voltar ao login.
- O e-mail digitado no login preenche o campo da recuperação, quando houver.
- Abordagem: rota de tela cheia, mesmo `Card` e tokens do login.

## 2. Decisions (locked)

| Tópico | Decisão |
|--------|---------|
| Fatia | Só login + recuperação de senha no app Expo. Sem QR, CRM, rules ou Functions. |
| Login | Link **Esqueci minha senha** abaixo do campo senha. Toque só navega. Login não envia e-mail de reset. |
| Recuperação | Rota `/forgot-password`. Mesmo visual do login. |
| Envio | `sendPasswordResetEmail` do Firebase Auth já usado no app. |
| Pós-envio | Permanece na recuperação. Alerta de sucesso. **Voltar ao login**. |
| Prefill | Query `email` com o valor já digitado no login (pode ir vazio). |
| Enumeração | Sucesso genérico mesmo se o e-mail não existir. Não revelar cadastro. |
| Rate limit | `too-many-requests` mostra a mensagem já usada no login. Sem retry em loop. |
| Sessão | Usuário autenticado na recuperação segue o mesmo redirect do login (`/(app)` ou `/blocked`). |
| Visual | Tokens CRM via kit do app: `Card`, `TextField`, `Button`, `Alert`, `Text`. Toque ≥ 44. Espaço múltiplo de 8. |
| i18n | `pt`, `en`, `es`. |

## 3. Goals

1. No login, **Esqueci minha senha** aparece abaixo da senha e abre a tela de recuperação.
2. A recuperação envia o link do Firebase e confirma o envio na própria tela.
3. O e-mail do login chega preenchido na recuperação.
4. Login e recuperação continuam acessíveis só sem sessão válida de salão, com safe area e light/dark.

## 4. Non-goals

- Redefinir a senha dentro do app (código, nova senha, deep link de `oobCode`)
- Tela extra só de confirmação (“verifique seu e-mail”)
- `formSheet` de autenticação
- QR de autenticação do garçom
- Mudança no CRM web (`/auth/firebase/reset-password`)
- Persistência, claims, Firestore ou caixa

## 5. Architecture

```
app/src/app/login.tsx              e-mail, senha, link → /forgot-password
app/src/app/forgot-password.tsx    e-mail, enviar link, sucesso, voltar
app/src/app/_layout.tsx            Stack.Screen forgot-password
app/src/locales/{pt,en,es}.json     chaves de login e reset
```

Expo Router: arquivo `forgot-password.tsx` vira a rota `/forgot-password`. Registrar no stack raiz com `headerShown: false` e animação `fade`, igual a `login`.

Navegação:

- Login → recuperação: `router.push({ pathname: '/forgot-password', params: { email } })` com `email` já trimado.
- Recuperação → login: `router.back()` se houver histórico; senão `router.replace('/login')`.

Sem helper novo em `erp-core`. Sem chamada HTTP além de Firebase Auth.

## 6. Components

**Login (`login.tsx`)**

Ordem no `Card`:

1. Logo e título **Entrar**
2. E-mail
3. Senha
4. Link **Esqueci minha senha**, alinhado à direita, `minHeight` = `touch.min`
5. Alerta de erro de login, se houver
6. Botão **Entrar**

Remover do login: `sendPasswordResetEmail`, estado `resetting` / `info`, e as chaves `login.resetNeedEmail` / `login.resetSent` nesta tela. O `busy` do login volta a ser só `submitting`.

O link não exige e-mail preenchido. Campo vazio abre a recuperação com e-mail vazio.

Redirect de sessão autenticada permanece como hoje.

**Recuperação (`forgot-password.tsx`)**

Mesmo fundo `background.neutral`, `SafeAreaView`, `KeyboardAvoidingView` e `Card` do login.

Ordem no `Card`:

1. Logo
2. Título **Esqueceu a senha?**
3. Texto de ajuda: informe o e-mail da conta e enviaremos um link para redefinir a senha
4. E-mail, valor inicial = query `email` (string trimada; qualquer outro tipo vira `''`)
5. Alerta de erro ou de sucesso
6. Botão **Enviar link**
7. **Voltar ao login**, `minHeight` = `touch.min`

Loading de sessão: mesmo spinner do login.

Se `user` já existir: `router.replace(blocked ? '/blocked' : '/(app)')`.

## 7. Data flow

1. Garçom toca **Esqueci minha senha**.
2. App abre `/forgot-password` com `email` da query.
3. Garçom confirma ou edita o e-mail e toca **Enviar link**.
4. App chama `sendPasswordResetEmail(auth, trimmedEmail)`.
5. Sucesso (incluindo e-mail inexistente): alerta `login.resetSent`. Formulário permanece. Sem navegação automática. O garçom pode editar o e-mail e enviar de novo; editar o e-mail limpa o alerta de sucesso.
6. **Voltar ao login** retorna ao login.
7. No campo de e-mail da recuperação, `returnKeyType` envia e `onSubmitEditing` dispara o mesmo fluxo do botão **Enviar link**.

Nenhuma escrita em Firestore. Nenhum token ou e-mail em log.

## 8. Error handling

| Caso | Comportamento |
|------|----------------|
| E-mail vazio | Alerta `login.resetNeedEmail`. Não chama Firebase. |
| E-mail sem `@` ou sem domínio mínimo | Alerta `reset.invalidEmail`. Não chama Firebase. |
| `too-many-requests` | Alerta `login.error.tooManyRequests`. Sem retry automático. |
| Outro erro de Auth/rede após e-mail válido | Alerta `reset.sendFailed`. Não mostrar stack. |
| E-mail inexistente | Tratar como sucesso (`login.resetSent`), para não enumerar contas. |
| Envio em andamento | Botão em loading; campos e voltar desabilitados. |
| Novo envio após sucesso | Permitido. Sem timer extra no client além do limite do Firebase. |

O login atual trata falha genérica de reset como sucesso. Nesta tela separada, falha real de rede/Auth (que não seja enumeração) mostra erro, porque o garçom está numa tela dedicada e precisa saber que o envio não saiu. `user-not-found` continua sucesso genérico.

Validação de formato: string trimada com exatamente um `@`, parte local não vazia, domínio com pelo menos um ponto. Sem regex elaborada.

## 9. i18n

Atualizar `login.forgotPassword`:

- pt: `Esqueci minha senha`
- en: `Forgot my password`
- es: `Olvidé mi contraseña`

Manter `login.resetNeedEmail`, `login.resetSent`, `login.error.tooManyRequests`.

Chaves novas:

| Chave | pt |
|-------|----|
| `reset.title` | Esqueceu a senha? |
| `reset.subtitle` | Informe o e-mail da conta e enviaremos um link para redefinir a senha. |
| `reset.submit` | Enviar link |
| `reset.back` | Voltar ao login |
| `reset.invalidEmail` | Informe um e-mail válido. |
| `reset.sendFailed` | Não foi possível enviar o e-mail de recuperação. |

Equivalentes em `en` e `es`.

## 10. Testing

- `app/`: `npx eslint --fix` + `--max-warnings=0` nos `.ts`/`.tsx` alterados e `npx tsc --noEmit`.
- Raiz: `./node_modules/.bin/tsc --noEmit` se algum arquivo da raiz mudar. Esta fatia não deve mudar a raiz.
- Simulator iPhone 17 Pro Max:
  - Login: link abaixo da senha, acima do botão Entrar.
  - Toque abre recuperação com o e-mail do login preenchido.
  - Recuperação vazia + Enviar link mostra `resetNeedEmail`.
  - E-mail inválido mostra `reset.invalidEmail`.
  - Voltar retorna ao login.
  - Light e dark.
  - Envio real de e-mail: só se houver conta de teste combinada; senão `not-run`. Proibido PASS falso.
- Android: mesmo contrato de layout quando houver emulador; senão `not-run`.

## 11. Done when

- Login não envia reset e mostra **Esqueci minha senha** abaixo da senha.
- `/forgot-password` envia o link do Firebase, preenche o e-mail do login e permanece na tela após o sucesso.
- Voltar ao login funciona.
- Usuário autenticado não permanece na recuperação.
- i18n `pt` / `en` / `es` completo.
- ESLint e TypeScript do app com zero erros e zero warnings.

## 12. Later slices (not this spec)

1. QR de autenticação do garçom gerado em `/dashboard/team/list`, lido no app.
