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
