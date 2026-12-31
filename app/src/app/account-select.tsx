/**
 * formSheet: pick language, theme, or store. Store switch updates Auth claims
 * through erpActions.switchActiveEnterprise, then refreshes the session.
 */

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import type { AccessibleWorkspace } from '@/api/workspaces';
import { listAccessibleWorkspaces, switchActiveEnterprise } from '@/api/workspaces';
import { useWaiterSession } from '@/auth/session';
import { FormSheetHeader } from '@/components/form-sheet-header';
import { SelectOptionRow } from '@/components/select-option-row';
import { SheetAuthGate } from '@/components/sheet-auth-gate';
import { useTheme } from '@/hooks/use-theme';
import { useThemePreference } from '@/hooks/use-theme-preference';
import type { Locale } from '@/i18n';
import { useI18n } from '@/i18n';
import { firstSearchParam } from '@/lib/route-params';
import { mapWriteError } from '@/lib/write-error';

// ----------------------------------------------------------------------

type SelectKind = 'language' | 'theme' | 'store';

function isSelectKind(value: string): value is SelectKind {
  return value === 'language' || value === 'theme' || value === 'store';
}

export default function AccountSelectScreen() {
  return (
    <SheetAuthGate>
      <AccountSelectBody />
    </SheetAuthGate>
  );
}

function AccountSelectBody() {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string | string[] }>();
  const kindParam = firstSearchParam(params.kind);
  const kind: SelectKind = isSelectKind(kindParam) ? kindParam : 'language';
  const { t, locale, setLocale } = useI18n();
  const { color, scheme, tokens } = useTheme();
  const { setPreference } = useThemePreference();
  const { enterpriseId, refreshSession, user } = useWaiterSession();
  const [workspaces, setWorkspaces] = useState<AccessibleWorkspace[]>([]);
  const [loadingStores, setLoadingStores] = useState(kind === 'store');
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const close = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/(app)/account');
  }, [router]);

  useEffect(() => {
    if (kind !== 'store') return undefined;
    let cancelled = false;
    listAccessibleWorkspaces()
      .then((result) => {
        if (!cancelled) setWorkspaces(result.workspaces ?? []);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          Alert.alert(
            '',
            mapWriteError(err, t, {
              generic: 'account.storeError',
              noNetwork: 'pos.error.noNetwork',
            })
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingStores(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, t]);

  const title =
    kind === 'theme' ? t('account.theme') : kind === 'store' ? t('account.store') : t('account.language');

  const pickLanguage = (next: Locale) => {
    setLocale(next);
    close();
  };

  const pickTheme = (next: 'light' | 'dark') => {
    setPreference(next);
    close();
  };

  const pickStore = async (target: AccessibleWorkspace) => {
    if (!user || switchingId) return;
    if (target.id === enterpriseId) {
      close();
      return;
    }
    setSwitchingId(target.id);
    try {
      await switchActiveEnterprise(target.id);
      await user.getIdToken(true);
      await refreshSession();
      close();
    } catch (err: unknown) {
      Alert.alert(
        '',
        mapWriteError(err, t, {
          generic: 'account.storeError',
          noNetwork: 'pos.error.noNetwork',
        })
      );
    } finally {
      setSwitchingId(null);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: color.background.paper }]}>
      <FormSheetHeader title={title} onClose={close} />
      <ScrollView contentContainerStyle={{ padding: tokens.spacing.unit * 2 }}>
        {kind === 'language'
          ? (['pt', 'en', 'es'] as const).map((value) => (
              <SelectOptionRow
                key={value}
                label={
                  value === 'en'
                    ? t('account.language.en')
                    : value === 'es'
                      ? t('account.language.es')
                      : t('account.language.pt')
                }
                onPress={() => pickLanguage(value)}
                selected={locale === value}
              />
            ))
          : null}

        {kind === 'theme'
          ? (['light', 'dark'] as const).map((value) => (
              <SelectOptionRow
                key={value}
                label={value === 'dark' ? t('account.theme.dark') : t('account.theme.light')}
                onPress={() => pickTheme(value)}
                selected={scheme === value}
              />
            ))
          : null}

        {kind === 'store' && loadingStores ? (
          <View style={styles.center}>
            <ActivityIndicator color={color.primary.main} size="large" />
          </View>
        ) : null}

        {kind === 'store' && !loadingStores
          ? workspaces.map((item) => (
              <SelectOptionRow
                key={item.id}
                disabled={Boolean(switchingId)}
                label={item.name}
                onPress={() => {
                  void pickStore(item);
                }}
                selected={item.id === enterpriseId}
              />
            ))
          : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 88,
  },
  container: {
    flex: 1,
  },
});
