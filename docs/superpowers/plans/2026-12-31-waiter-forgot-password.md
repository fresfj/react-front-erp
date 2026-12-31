# Recuperação de senha no app do Garçom Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No login do app, **Esqueci minha senha** fica abaixo da senha e abre `/forgot-password`, que envia o link do Firebase e confirma o envio na própria tela.

**Architecture:** Helpers puros leem a query `email`, validam o formato e classificam o erro de `sendPasswordResetEmail`. O login só navega. A tela `forgot-password.tsx` usa o mesmo `Card` do login, preenche o e-mail, envia o link e permanece com o alerta de sucesso. Sem CRM, sem QR, sem Firestore.

**Tech Stack:** Expo SDK 58, Expo Router, React Native 0.88, Firebase Auth (`firebase/auth`), `@erp/design-tokens`, Vitest na raiz.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-31-waiter-forgot-password-design.md`
- Só login + recuperação no `app/`. Sem QR, CRM, rules ou Functions
- Login: link **Esqueci minha senha** abaixo do campo senha. Toque só navega. Login não envia e-mail de reset
- Recuperação: rota `/forgot-password`. Mesmo visual do login
- Envio: `sendPasswordResetEmail` do Firebase Auth já usado no app
- Pós-envio: permanece na recuperação. Alerta de sucesso. **Voltar ao login**
- Prefill: query `email` com o valor já digitado no login (pode ir vazio)
- Enumeração: sucesso genérico mesmo se o e-mail não existir. Não revelar cadastro
- Rate limit: `too-many-requests` mostra a mensagem já usada no login. Sem retry em loop
- Sessão: usuário autenticado na recuperação segue o mesmo redirect do login (`/(app)` ou `/blocked`)
- Visual: kit do app `Card`, `TextField`, `Button`, `Alert`, `Text`. Toque ≥ 44. Espaço múltiplo de 8
- i18n: `pt`, `en`, `es`. `LocaleKey` é `keyof typeof pt` — as três línguas precisam das mesmas chaves
- App: `npx eslint --max-warnings=0` e `npx tsc --noEmit` em `app/`
- Testes: `yarn vitest run app/src/lib/password-reset.test.ts` na raiz
- Commit só quando o usuário pedir
- Smoke nativo sem Simulator = `not-run`. Proibido PASS falso
- Não instalar pacote novo
- Não logar e-mail, token ou senha

## File map

| File | Responsibility |
|------|----------------|
| `app/src/lib/password-reset.ts` | Query `email`, formato, classificação de erro Auth |
| `app/src/lib/password-reset.test.ts` | Casos dos helpers |
| `app/src/locales/pt.json` | Copy pt |
| `app/src/locales/en.json` | Copy en |
| `app/src/locales/es.json` | Copy es |
| `app/src/app/forgot-password.tsx` | Tela de recuperação |
| `app/src/app/_layout.tsx` | `Stack.Screen name="forgot-password"` |
| `app/src/app/login.tsx` | Link abaixo da senha; sem envio de reset |

---

### Task 1: Helpers puros de recuperação

**Files:**
- Create: `app/src/lib/password-reset.ts`
- Create: `app/src/lib/password-reset.test.ts`

**Interfaces:**
- Consumes: nada
- Produces:
  - `firstSearchParam(value: string | string[] | undefined): string`
  - `isResetEmailFormat(email: string): boolean`
  - `PasswordResetFailure = 'too-many-requests' | 'user-not-found' | 'failed'`
  - `classifyPasswordResetError(message: string): PasswordResetFailure`

- [ ] **Step 1: Write the failing test**

Create `app/src/lib/password-reset.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
  classifyPasswordResetError,
  firstSearchParam,
  isResetEmailFormat,
} from './password-reset';

describe('firstSearchParam', () => {
  it('trims a string param', () => {
    expect(firstSearchParam('  ana@loja.com  ')).toBe('ana@loja.com');
  });

  it('uses the first array value', () => {
    expect(firstSearchParam(['  ana@loja.com  ', 'other'])).toBe('ana@loja.com');
  });

  it('returns empty for missing or empty array', () => {
    expect(firstSearchParam(undefined)).toBe('');
    expect(firstSearchParam([])).toBe('');
  });
});

describe('isResetEmailFormat', () => {
  it('accepts a simple email', () => {
    expect(isResetEmailFormat('ana@loja.com')).toBe(true);
  });

  it('rejects empty, missing at, extra at, and domain without a dot', () => {
    expect(isResetEmailFormat('')).toBe(false);
    expect(isResetEmailFormat('ana')).toBe(false);
    expect(isResetEmailFormat('ana@@loja.com')).toBe(false);
    expect(isResetEmailFormat('ana@loja')).toBe(false);
    expect(isResetEmailFormat('@loja.com')).toBe(false);
    expect(isResetEmailFormat('ana@.com')).toBe(false);
    expect(isResetEmailFormat('ana@loja.')).toBe(false);
  });
});

describe('classifyPasswordResetError', () => {
  it('maps too-many-requests and user-not-found', () => {
    expect(classifyPasswordResetError('Firebase: Error (auth/too-many-requests).')).toBe(
      'too-many-requests'
    );
    expect(classifyPasswordResetError('Firebase: Error (auth/user-not-found).')).toBe(
      'user-not-found'
    );
  });

  it('maps other messages to failed', () => {
    expect(classifyPasswordResetError('network request failed')).toBe('failed');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run from repo root:

```bash
yarn vitest run app/src/lib/password-reset.test.ts
```

Expected: FAIL with cannot find module `./password-reset`

- [ ] **Step 3: Write minimal implementation**

Create `app/src/lib/password-reset.ts`:

```ts
/**
 * Pure password-reset helpers. No Firebase or React Native imports (vitest-safe).
 */

// ----------------------------------------------------------------------

export type PasswordResetFailure = 'too-many-requests' | 'user-not-found' | 'failed';

export function firstSearchParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return (value[0] ?? '').trim();
  if (typeof value === 'string') return value.trim();
  return '';
}

export function isResetEmailFormat(email: string): boolean {
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return false;
  if (trimmed.indexOf('@', at + 1) !== -1) return false;
  const domain = trimmed.slice(at + 1);
  const dot = domain.indexOf('.');
  return dot > 0 && dot < domain.length - 1;
}

export function classifyPasswordResetError(message: string): PasswordResetFailure {
  if (message.includes('too-many-requests')) return 'too-many-requests';
  if (message.includes('user-not-found')) return 'user-not-found';
  return 'failed';
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
yarn vitest run app/src/lib/password-reset.test.ts
```

Expected: PASS, 7 tests

- [ ] **Step 5: Lint and typecheck**

```bash
cd app && npx eslint --fix src/lib/password-reset.ts src/lib/password-reset.test.ts && npx eslint --max-warnings=0 src/lib/password-reset.ts src/lib/password-reset.test.ts && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 6: Commit**

Skip. Commit only if the user asks.

---

### Task 2: i18n pt / en / es

**Files:**
- Modify: `app/src/locales/pt.json`
- Modify: `app/src/locales/en.json`
- Modify: `app/src/locales/es.json`

**Interfaces:**
- Consumes: nada
- Produces keys: `login.forgotPassword`, `reset.title`, `reset.subtitle`, `reset.submit`, `reset.back`, `reset.invalidEmail`, `reset.sendFailed`. Keep `login.resetNeedEmail` and `login.resetSent`.

- [ ] **Step 1: Update Portuguese**

In `app/src/locales/pt.json` set:

```json
"login.forgotPassword": "Esqueci minha senha",
```

Keep:

```json
"login.resetNeedEmail": "Informe o e-mail para redefinir a senha.",
"login.resetSent": "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.",
```

Add after `login.resetSent`:

```json
"reset.title": "Esqueceu a senha?",
"reset.subtitle": "Informe o e-mail da conta e enviaremos um link para redefinir a senha.",
"reset.submit": "Enviar link",
"reset.back": "Voltar ao login",
"reset.invalidEmail": "Informe um e-mail válido.",
"reset.sendFailed": "Não foi possível enviar o e-mail de recuperação.",
```

- [ ] **Step 2: Update English**

In `app/src/locales/en.json` set:

```json
"login.forgotPassword": "Forgot my password",
```

Add after `login.resetSent`:

```json
"reset.title": "Forgot password?",
"reset.subtitle": "Enter the account email and we will send a link to reset the password.",
"reset.submit": "Send link",
"reset.back": "Back to sign in",
"reset.invalidEmail": "Enter a valid email.",
"reset.sendFailed": "Could not send the recovery email.",
```

- [ ] **Step 3: Update Spanish**

In `app/src/locales/es.json` set:

```json
"login.forgotPassword": "Olvidé mi contraseña",
```

Add after `login.resetSent`:

```json
"reset.title": "¿Olvidó la contraseña?",
"reset.subtitle": "Ingrese el correo de la cuenta y enviaremos un enlace para restablecer la contraseña.",
"reset.submit": "Enviar enlace",
"reset.back": "Volver al inicio de sesión",
"reset.invalidEmail": "Ingrese un correo válido.",
"reset.sendFailed": "No fue posible enviar el correo de recuperación.",
```

- [ ] **Step 4: Confirm key parity**

```bash
node -e "const pt=require('./app/src/locales/pt.json'); const en=require('./app/src/locales/en.json'); const es=require('./app/src/locales/es.json'); const keys=['login.forgotPassword','reset.title','reset.subtitle','reset.submit','reset.back','reset.invalidEmail','reset.sendFailed']; for (const k of keys) { if (!pt[k]||!en[k]||!es[k]) { console.error('missing', k); process.exit(1);} } console.log('ok', keys.length);"
```

Expected: `ok 7`

- [ ] **Step 5: Commit**

Skip. Commit only if the user asks.

---

### Task 3: Tela `/forgot-password` e rota no stack

**Files:**
- Create: `app/src/app/forgot-password.tsx`
- Modify: `app/src/app/_layout.tsx:161-162`

**Interfaces:**
- Consumes: `firstSearchParam`, `isResetEmailFormat`, `classifyPasswordResetError` from `@/lib/password-reset`; i18n keys from Task 2
- Produces: route `/forgot-password` with optional query `email`

- [ ] **Step 1: Register the stack screen**

In `app/src/app/_layout.tsx`, after `<Stack.Screen name="login" />`, add:

```tsx
              <Stack.Screen name="forgot-password" />
```

Keep `screenOptions={{ animation: 'fade', headerShown: false }}`.

- [ ] **Step 2: Create the recovery screen**

Create `app/src/app/forgot-password.tsx`:

```tsx
import { sendPasswordResetEmail } from 'firebase/auth';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';

import { auth } from '@/lib/firebase';
import {
  classifyPasswordResetError,
  firstSearchParam,
  isResetEmailFormat,
} from '@/lib/password-reset';
import { Alert, Button, Card, Text, TextField } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useWaiterSession } from '@/auth/session';
import { useI18n } from '@/i18n';

export default function ForgotPasswordScreen() {
  const { user, loading, blocked } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();
  const params = useLocalSearchParams<{ email?: string | string[] }>();

  const [email, setEmail] = useState(() => firstSearchParam(params.email));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) {
      router.replace(blocked ? '/blocked' : '/(app)');
    }
  }, [loading, user, blocked]);

  const handleEmailChange = (value: string) => {
    setEmail(value);
    setInfo(null);
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/login');
  };

  const handleSubmit = async () => {
    if (submitting) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setError(t('login.resetNeedEmail'));
      setInfo(null);
      return;
    }
    if (!isResetEmailFormat(trimmed)) {
      setError(t('reset.invalidEmail'));
      setInfo(null);
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordResetEmail(auth, trimmed);
      setError(null);
      setInfo(t('login.resetSent'));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      const kind = classifyPasswordResetError(msg);
      if (kind === 'too-many-requests') {
        setError(t('login.error.tooManyRequests'));
        setInfo(null);
        return;
      }
      if (kind === 'user-not-found') {
        setError(null);
        setInfo(t('login.resetSent'));
        return;
      }
      setError(t('reset.sendFailed'));
      setInfo(null);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.background.default,
        }}
      >
        <ActivityIndicator size="large" color={color.primary.main} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.background.neutral }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.background.neutral,
          paddingHorizontal: tokens.spacing.unit * 3,
        }}
      >
        <Card style={{ width: '100%', gap: tokens.spacing.unit * 2 }}>
          <Image
            source={require('@/assets/images/logo-single.png')}
            style={{ width: 76, height: 76, alignSelf: 'center' }}
            resizeMode="contain"
            accessibilityLabel="logo"
          />

          <Text variant="h5" style={{ textAlign: 'center' }}>
            {t('reset.title')}
          </Text>

          <Text variant="body2" style={{ textAlign: 'center', color: color.text.secondary }}>
            {t('reset.subtitle')}
          </Text>

          <TextField
            label={t('login.email')}
            value={email}
            onChangeText={handleEmailChange}
            placeholder={t('login.email')}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            disabled={submitting}
            onSubmitEditing={handleSubmit}
            returnKeyType="send"
          />

          {error ? <Alert severity="error">{error}</Alert> : null}
          {info ? <Alert severity="info">{info}</Alert> : null}

          <Button
            label={t('reset.submit')}
            onPress={handleSubmit}
            loading={submitting}
            disabled={submitting}
          />

          <Pressable
            onPress={handleBack}
            disabled={submitting}
            accessibilityRole="button"
            style={{
              alignSelf: 'center',
              minHeight: tokens.touch.min,
              justifyContent: 'center',
              opacity: submitting ? tokens.color.action.disabledOpacity : 1,
            }}
          >
            <Text variant="body2" style={{ color: color.text.secondary }}>
              {t('reset.back')}
            </Text>
          </Pressable>
        </Card>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
```

If `npx eslint --fix` reorders imports, keep the reordered result.

- [ ] **Step 3: Lint and typecheck**

```bash
cd app && npx eslint --fix src/app/forgot-password.tsx src/app/_layout.tsx && npx eslint --max-warnings=0 src/app/forgot-password.tsx src/app/_layout.tsx && npx tsc --noEmit
```

Expected: no warnings, no errors. If typed routes reject `/forgot-password`, confirm the file name is `forgot-password.tsx` and `_layout.tsx` lists `forgot-password`. Do not invent a routes file.

- [ ] **Step 4: Commit**

Skip. Commit only if the user asks.

---

### Task 4: Login — link abaixo da senha, sem envio de reset

**Files:**
- Modify: `app/src/app/login.tsx`

**Interfaces:**
- Consumes: route `/forgot-password` from Task 3; key `login.forgotPassword` from Task 2
- Produces: login that only navigates; no `sendPasswordResetEmail`

- [ ] **Step 1: Replace `login.tsx`**

Write `app/src/app/login.tsx`:

```tsx
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Alert, Button, Card, Text, TextField } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useWaiterSession } from '@/auth/session';
import { useI18n } from '@/i18n';

export default function LoginScreen() {
  const { user, loading, blocked, signIn } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) {
      router.replace(blocked ? '/blocked' : '/(app)');
    }
  }, [loading, user, blocked]);

  const handleSubmit = async () => {
    if (!email.trim() || !password) {
      setError(t('login.error.required'));
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email.trim(), password);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.includes('invalid-credential') ||
        msg.includes('wrong-password') ||
        msg.includes('user-not-found')
      ) {
        setError(t('login.error.invalidCredential'));
      } else if (msg.includes('too-many-requests')) {
        setError(t('login.error.tooManyRequests'));
      } else {
        setError(t('login.error.generic'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = () => {
    if (submitting) return;
    router.push({
      pathname: '/forgot-password',
      params: { email: email.trim() },
    });
  };

  if (loading) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.background.default,
        }}
      >
        <ActivityIndicator size="large" color={color.primary.main} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.background.neutral }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.background.neutral,
          paddingHorizontal: tokens.spacing.unit * 3,
        }}
      >
        <Card style={{ width: '100%', gap: tokens.spacing.unit * 2 }}>
          <Image
            source={require('@/assets/images/logo-single.png')}
            style={{ width: 76, height: 76, alignSelf: 'center' }}
            resizeMode="contain"
            accessibilityLabel="logo"
          />

          <Text variant="h5" style={{ textAlign: 'center' }}>
            {t('login.title')}
          </Text>

          <TextField
            label={t('login.email')}
            value={email}
            onChangeText={setEmail}
            placeholder={t('login.email')}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            disabled={submitting}
          />

          <TextField
            label={t('login.password')}
            value={password}
            onChangeText={setPassword}
            placeholder={t('login.password')}
            secureTextEntry={!showPassword}
            disabled={submitting}
            rightIcon={showPassword ? 'eye-off' : 'eye'}
            onRightIconPress={() => setShowPassword((current) => !current)}
            onSubmitEditing={handleSubmit}
            returnKeyType="go"
          />

          <Pressable
            onPress={handleForgot}
            disabled={submitting}
            accessibilityRole="button"
            style={{
              alignSelf: 'flex-end',
              minHeight: tokens.touch.min,
              justifyContent: 'center',
              opacity: submitting ? tokens.color.action.disabledOpacity : 1,
            }}
          >
            <Text variant="body2" style={{ color: color.text.secondary }}>
              {t('login.forgotPassword')}
            </Text>
          </Pressable>

          {error ? <Alert severity="error">{error}</Alert> : null}

          <Button
            label={t('login.submit')}
            onPress={handleSubmit}
            loading={submitting}
            disabled={submitting}
          />
        </Card>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
```

Confirm after edit: `login.tsx` has no `sendPasswordResetEmail`, no `firebase/auth`, no `resetting`, no `info`.

- [ ] **Step 2: Lint and typecheck**

```bash
cd app && npx eslint --fix src/app/login.tsx && npx eslint --max-warnings=0 src/app/login.tsx && npx tsc --noEmit
```

Expected: no warnings, no errors

- [ ] **Step 3: Commit**

Skip. Commit only if the user asks.

---

### Task 5: Verificação e smoke no Simulator

**Files:**
- Modify: none unless lint/tsc finds a defect in Tasks 1–4 files

**Interfaces:**
- Consumes: helpers, i18n, `/forgot-password`, login from Tasks 1–4
- Produces: lint/tsc evidence and honest smoke notes

- [ ] **Step 1: Re-run unit tests**

```bash
yarn vitest run app/src/lib/password-reset.test.ts
```

Expected: PASS, 7 tests

- [ ] **Step 2: Lint and typecheck the slice**

```bash
cd app && npx eslint --fix src/lib/password-reset.ts src/lib/password-reset.test.ts src/app/forgot-password.tsx src/app/login.tsx src/app/_layout.tsx && npx eslint --max-warnings=0 src/lib/password-reset.ts src/lib/password-reset.test.ts src/app/forgot-password.tsx src/app/login.tsx src/app/_layout.tsx && npx tsc --noEmit
```

Expected: no warnings, no errors

This slice must not change the repo root. Skip root `tsc --noEmit` unless a root file changed.

- [ ] **Step 3: Simulator smoke on iPhone 17 Pro Max**

Use the running `npx expo run:ios --device "iPhone 17 Pro Max"` session. Metro/dev client, not Expo Go. If the session is stale, reload the app. Sign out first so login is visible.

1. Login: **Esqueci minha senha** is below the password field and above **Entrar**. The old link between email and password is gone.
2. Type an email on login, tap the link: recovery opens with that email filled.
3. Clear the email, tap **Enviar link**: `login.resetNeedEmail`.
4. Type `ana@loja`, tap **Enviar link**: `reset.invalidEmail`.
5. **Voltar ao login** returns to login.
6. Light and dark: card readable, safe area intact.
7. Real Firebase send: `not-run` unless a test account was agreed. Do not claim PASS.

Android: `not-run` if there is no emulator.

- [ ] **Step 4: Scope check**

Confirm these were not modified by this plan:

- `src/sections/auth/firebase/firebase-reset-password-view.tsx`
- `src/sections/team/view/team-list-view.tsx`
- `firestore.rules`
- `functions/index.js`

QR auth remains unimplemented.
