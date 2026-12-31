import { router } from 'expo-router';
import { sendPasswordResetEmail } from 'firebase/auth';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  View,
} from 'react-native';

import { auth } from '@/lib/firebase';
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
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Redirect away if already authenticated.
  useEffect(() => {
    if (!loading && user) {
      router.replace(blocked ? '/blocked' : '/(app)');
    }
  }, [loading, user, blocked]);

  const busy = submitting || resetting;

  const handleSubmit = async () => {
    if (!email.trim() || !password) {
      setError(t('login.error.required'));
      setInfo(null);
      return;
    }
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      await signIn(email.trim(), password);
      // onAuthStateChanged will update session; useEffect above will redirect.
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      // Simplify Firebase error messages for the user.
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

  const handleForgot = async () => {
    if (busy) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setError(t('login.resetNeedEmail'));
      setInfo(null);
      return;
    }
    setResetting(true);
    try {
      await sendPasswordResetEmail(auth, trimmed);
      setError(null);
      setInfo(t('login.resetSent'));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('too-many-requests')) {
        setError(t('login.error.tooManyRequests'));
        setInfo(null);
        return;
      }
      setError(null);
      setInfo(t('login.resetSent'));
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.background.default,
        }}
      >
        <ActivityIndicator size="large" color={color.primary.main} />
      </View>
    );
  }

  return (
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
          disabled={busy}
        />

        <Pressable
          onPress={handleForgot}
          disabled={busy}
          accessibilityRole="button"
          style={{
            alignSelf: 'flex-end',
            minHeight: tokens.touch.min,
            justifyContent: 'center',
            opacity: busy ? tokens.color.action.disabledOpacity : 1,
          }}
        >
          <Text variant="body2" style={{ color: color.text.secondary }}>
            {t('login.forgotPassword')}
          </Text>
        </Pressable>

        <TextField
          label={t('login.password')}
          value={password}
          onChangeText={setPassword}
          placeholder={t('login.password')}
          secureTextEntry={!showPassword}
          disabled={busy}
          rightIcon={showPassword ? 'eye-off' : 'eye'}
          onRightIconPress={() => setShowPassword((current) => !current)}
          onSubmitEditing={handleSubmit}
          returnKeyType="go"
        />

        {error ? <Alert severity="error">{error}</Alert> : null}
        {info ? <Alert severity="info">{info}</Alert> : null}

        <Button
          label={t('login.submit')}
          onPress={handleSubmit}
          loading={submitting}
          disabled={busy}
        />
      </Card>
    </KeyboardAvoidingView>
  );
}
