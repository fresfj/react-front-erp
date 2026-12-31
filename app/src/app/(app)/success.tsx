/**
 * Full-screen success after a kitchen order or POS sale.
 * Query params only: kind, tableId. No enterpriseId.
 */

import { ActivityIndicator, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';

import { useWaiterSession } from '@/auth/session';
import { StatusScreen } from '@/components/status-screen';
import { useTheme } from '@/hooks/use-theme';
import { useI18n } from '@/i18n';

// ----------------------------------------------------------------------

export type SuccessKind = 'table-order' | 'pos-sale';

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function isSuccessKind(value: string | undefined): value is SuccessKind {
  return value === 'table-order' || value === 'pos-sale';
}

// ----------------------------------------------------------------------

export default function SuccessScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { canPos, loading } = useWaiterSession();
  const { color } = useTheme();
  const params = useLocalSearchParams<{ kind?: string | string[]; tableId?: string | string[] }>();
  const kind = firstParam(params.kind);
  const tableId = firstParam(params.tableId);

  if (loading) {
    return (
      <View
        style={{
          alignItems: 'center',
          backgroundColor: color.background.default,
          flex: 1,
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator color={color.primary.main} size="large" />
      </View>
    );
  }

  if (!isSuccessKind(kind)) {
    return <Redirect href="/(app)" />;
  }

  if (kind === 'pos-sale' && !canPos) {
    return <Redirect href="/(app)" />;
  }

  const isTableOrder = kind === 'table-order';

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
      <StatusScreen
        variant="success"
        title={isTableOrder ? t('success.tableTitle') : t('success.posTitle')}
        subtitle={isTableOrder ? t('success.tableSubtitle') : t('success.posSubtitle')}
        primaryLabel={isTableOrder ? t('success.backTable') : t('success.backPos')}
        onPrimary={() => {
          if (isTableOrder && tableId) {
            router.replace({
              params: { tableId },
              pathname: '/(app)/table/[tableId]',
            });
            return;
          }
          router.replace(isTableOrder ? '/(app)' : '/(app)/pos');
        }}
        secondaryLabel={t('success.backTables')}
        onSecondary={() => {
          router.replace('/(app)');
        }}
      />
    </SafeAreaView>
  );
}
