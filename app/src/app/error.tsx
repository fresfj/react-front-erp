/**
 * Preview / deep-link error route. Same layout as the Error Boundary.
 * Retry returns to `/`. Home uses session. No stack traces.
 */

import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useWaiterSession } from '@/auth/session';
import { StatusScreen } from '@/components/status-screen';
import { useI18n } from '@/i18n';

// ----------------------------------------------------------------------

export default function ErrorScreen() {
  const router = useRouter();
  const { user } = useWaiterSession();
  const { t } = useI18n();

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
      <StatusScreen
        variant="error"
        title={t('app.error.title')}
        subtitle={t('app.error.message')}
        primaryLabel={t('app.error.retry')}
        onPrimary={() => {
          router.replace('/');
        }}
        secondaryLabel={t('app.error.home')}
        onSecondary={() => {
          router.replace(user ? '/(app)' : '/login');
        }}
      />
    </SafeAreaView>
  );
}
