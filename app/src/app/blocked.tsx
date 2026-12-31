import { router } from 'expo-router';
import { ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Text } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useWaiterSession } from '@/auth/session';
import { useI18n } from '@/i18n';

export default function BlockedScreen() {
  const { signOut, loading } = useWaiterSession();
  const { t } = useI18n();
  const { color, tokens } = useTheme();

  const handleLogout = async () => {
    await signOut();
    router.replace('/login');
  };

  return (
    <SafeAreaView
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color.background.neutral,
        paddingHorizontal: tokens.spacing.unit * 3,
      }}
    >
      <Card style={{ width: '100%', alignItems: 'center', gap: 12 }}>
        <Text variant="h5" style={{ fontSize: 48 }}>
          🚫
        </Text>
        <Text variant="h5">{t('blocked.title')}</Text>
        <Text variant="body2" style={{ textAlign: 'center', color: color.text.secondary }}>
          {t('blocked.message')}
        </Text>

        {loading ? (
          <ActivityIndicator color={color.primary.main} />
        ) : (
          <Button
            label={t('blocked.logout')}
            onPress={handleLogout}
            disabled={loading}
            color="inherit"
          />
        )}
      </Card>
    </SafeAreaView>
  );
}
