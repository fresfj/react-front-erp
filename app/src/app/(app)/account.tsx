/**
 * app/src/app/(app)/account.tsx
 *
 * Conta (Account) screen — CRM-drawer-like list:
 * avatar initial, name, email, role badge, enterprise, sound, language, logout.
 */

import { router } from 'expo-router';
import { Pressable, ScrollView, Switch, View } from 'react-native';

import type { TenantRole } from '@/auth/claims';
import { useWaiterSession } from '@/auth/session';
import { Button, Chip, Icon, Text } from '@/components/ui';
import { useSound } from '@/hooks/use-sound';
import { useTheme } from '@/hooks/use-theme';
import type { Locale, LocaleKey } from '@/i18n';
import { useI18n } from '@/i18n';
import { hexAlpha } from '@/lib/color-alpha';

const LANGUAGE_CHIPS: { label: string; value: Locale }[] = [
  { label: 'PT', value: 'pt' },
  { label: 'EN', value: 'en' },
  { label: 'ES', value: 'es' },
];

function roleLabelKey(role: TenantRole): LocaleKey {
  if (role === 'admin') return 'account.role.admin';
  if (role === 'gestor') return 'account.role.gestor';
  return 'account.role.operador';
}

function avatarInitial(displayName: string | null | undefined, email: string | null | undefined) {
  const source = (displayName || email || '—').trim();
  return source.charAt(0).toUpperCase();
}

export default function AccountScreen() {
  const { user, enterpriseId, role, signOut, loading } = useWaiterSession();
  const { t, locale, setLocale } = useI18n();
  const { color, tokens } = useTheme();
  const { soundEnabled, setSoundEnabled } = useSound();

  const handleLogout = async () => {
    await signOut();
    router.replace('/login');
  };

  const displayName = user?.displayName || user?.email || '—';
  const unit = tokens.spacing.unit;
  const avatarSize = unit * 8;

  return (
    <ScrollView
      style={{ backgroundColor: color.background.neutral, flex: 1 }}
      contentContainerStyle={{
        gap: unit * 2,
        paddingBottom: unit * 4,
        paddingHorizontal: unit * 3,
        paddingTop: unit * 3,
      }}
    >
      <View
        style={{
          alignItems: 'center',
          backgroundColor: color.background.paper,
          borderRadius: tokens.radius.lg,
          gap: unit,
          paddingHorizontal: unit * 2,
          paddingVertical: unit * 3,
        }}
      >
        <View
          style={{
            alignItems: 'center',
            backgroundColor: color.primary.main,
            borderRadius: avatarSize / 2,
            height: avatarSize,
            justifyContent: 'center',
            width: avatarSize,
          }}
        >
          <Text variant="h4" style={{ color: color.primary.contrastText }}>
            {avatarInitial(user?.displayName, user?.email)}
          </Text>
        </View>
        <Text variant="h5" numberOfLines={1}>
          {displayName}
        </Text>
        {user?.email ? (
          <Text variant="body2" numberOfLines={1} style={{ color: color.text.secondary }}>
            {user.email}
          </Text>
        ) : null}
        {role ? (
          <View style={{ alignItems: 'center' }}>
            <Chip label={t(roleLabelKey(role))} color="info" />
          </View>
        ) : null}
        {enterpriseId ? (
          <Text variant="body2" style={{ color: color.text.secondary }}>
            {t('account.enterprise')} {enterpriseId}
          </Text>
        ) : null}
      </View>

      <View
        style={{
          backgroundColor: color.background.paper,
          borderRadius: tokens.radius.lg,
          overflow: 'hidden',
        }}
      >
        <View
          style={{
            alignItems: 'center',
            flexDirection: 'row',
            gap: unit * 2,
            minHeight: tokens.touch.min,
            paddingHorizontal: unit * 2,
            paddingVertical: unit,
          }}
        >
          <Icon
            name={soundEnabled ? 'sound-on' : 'sound-off'}
            color={color.text.secondary}
          />
          <Text variant="subtitle2" style={{ color: color.text.primary, flex: 1 }}>
            {soundEnabled ? t('account.soundOn') : t('account.soundOff')}
          </Text>
          <View
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: tokens.touch.min,
              minWidth: tokens.touch.min,
            }}
          >
            <Switch
              accessibilityRole="switch"
              ios_backgroundColor={hexAlpha(color.grey['500'], 0.48)}
              onValueChange={setSoundEnabled}
              thumbColor={color.common.white}
              trackColor={{
                false: hexAlpha(color.grey['500'], 0.48),
                true: color.primary.main,
              }}
              value={soundEnabled}
            />
          </View>
        </View>

        <View style={{ backgroundColor: hexAlpha(color.grey['500'], 0.2), height: 1 }} />

        <View
          style={{
            gap: unit,
            minHeight: tokens.touch.min,
            paddingHorizontal: unit * 2,
            paddingVertical: unit * 2,
          }}
        >
          <Text variant="subtitle2" style={{ color: color.text.secondary }}>
            {t('account.language')}
          </Text>
          <View style={{ flexDirection: 'row', gap: unit }}>
            {LANGUAGE_CHIPS.map(({ label, value }) => {
              const active = locale === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setLocale(value)}
                  style={{
                    alignItems: 'center',
                    backgroundColor: active ? color.primary.main : 'transparent',
                    borderColor: active ? color.primary.main : color.grey['300'],
                    borderRadius: tokens.radius.md,
                    borderWidth: 1,
                    flex: 1,
                    justifyContent: 'center',
                    minHeight: tokens.touch.min,
                    minWidth: tokens.touch.min,
                    paddingHorizontal: unit,
                    paddingVertical: unit,
                  }}
                >
                  <Text
                    variant="caption"
                    style={{
                      color: active ? color.primary.contrastText : color.text.secondary,
                      fontWeight: active ? '600' : '400',
                      textAlign: 'center',
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <Button
        color="error"
        disabled={loading}
        label={t('account.logout')}
        loading={loading}
        onPress={handleLogout}
        variant="outlined"
      />
    </ScrollView>
  );
}
