/**
 * app/src/app/(app)/account.tsx
 *
 * Conta: profile with logout icon, sound, language/theme/store rows.
 */

import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fetchMemberDoc } from '@/api/member';
import type { AccessibleWorkspace } from '@/api/workspaces';
import { listAccessibleWorkspaces } from '@/api/workspaces';
import type { TenantRole } from '@/auth/claims';
import { useWaiterSession } from '@/auth/session';
import { Chip, Icon, Text } from '@/components/ui';
import { useSound } from '@/hooks/use-sound';
import { useTheme } from '@/hooks/use-theme';
import type { Locale, LocaleKey } from '@/i18n';
import { useI18n } from '@/i18n';
import { resolveAccountPhotoUrl } from '@/lib/account-photo';
import { hexAlpha } from '@/lib/color-alpha';

function roleLabelKey(role: TenantRole): LocaleKey {
  if (role === 'admin') return 'account.role.admin';
  if (role === 'gestor') return 'account.role.gestor';
  return 'account.role.operador';
}

function localeLabelKey(locale: Locale): LocaleKey {
  if (locale === 'en') return 'account.language.en';
  if (locale === 'es') return 'account.language.es';
  return 'account.language.pt';
}

function avatarInitial(displayName: string | null | undefined, email: string | null | undefined) {
  const source = (displayName || email || '—').trim();
  return source.charAt(0).toUpperCase();
}

export default function AccountScreen() {
  const { user, enterpriseId, role, signOut, loading } = useWaiterSession();
  const { t, locale } = useI18n();
  const { color, scheme, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { soundEnabled, setSoundEnabled } = useSound();
  const [workspaces, setWorkspaces] = useState<AccessibleWorkspace[]>([]);
  const [memberPhoto, setMemberPhoto] = useState<{ uid: string; url: string | null } | null>(null);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listAccessibleWorkspaces()
      .then((result) => {
        if (!cancelled) setWorkspaces(result.workspaces ?? []);
      })
      .catch(() => {
        if (!cancelled) setWorkspaces([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enterpriseId]);

  useEffect(() => {
    let cancelled = false;
    const uid = user?.uid;
    if (!enterpriseId || !uid) return undefined;
    fetchMemberDoc(enterpriseId, uid)
      .then((member) => {
        if (!cancelled) setMemberPhoto({ uid, url: member?.photoURL ?? null });
      })
      .catch(() => {
        if (!cancelled) setMemberPhoto({ uid, url: null });
      });
    return () => {
      cancelled = true;
    };
  }, [enterpriseId, user?.uid]);

  const handleLogout = async () => {
    await signOut();
    router.replace('/login');
  };

  const displayName = user?.displayName || user?.email || '—';
  const unit = tokens.spacing.unit;
  const avatarSize = unit * 8;
  const memberPhotoUrl = memberPhoto && memberPhoto.uid === user?.uid ? memberPhoto.url : null;
  const resolvedPhotoUrl = resolveAccountPhotoUrl(memberPhotoUrl, user?.photoURL);
  const photoUrl = resolvedPhotoUrl && resolvedPhotoUrl !== failedPhotoUrl ? resolvedPhotoUrl : null;
  const currentStore = workspaces.find((item) => item.id === enterpriseId);
  const canSwitchStore = workspaces.length > 1;

  return (
    <View style={{ backgroundColor: color.background.neutral, flex: 1 }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          gap: unit * 2,
          paddingBottom: unit * 7 + insets.bottom,
          paddingHorizontal: unit * 3,
          paddingTop: insets.top + unit * 3,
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
            position: 'relative',
          }}
        >
          <Pressable
            accessibilityLabel={t('account.logout')}
            accessibilityRole="button"
            disabled={loading}
            onPress={() => {
              void handleLogout();
            }}
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              right: unit,
              minHeight: tokens.touch.min,
              minWidth: tokens.touch.min,
              position: 'absolute',
              top: unit,
            }}
          >
            <Icon color={color.error.main} name="logout" size={22} />
          </Pressable>
          <View
            style={{
              alignItems: 'center',
              backgroundColor: color.primary.main,
              borderRadius: avatarSize / 2,
              height: avatarSize,
              justifyContent: 'center',
              overflow: 'hidden',
              width: avatarSize,
            }}
          >
            {photoUrl ? (
              <Image
                accessibilityLabel={displayName}
                contentFit="cover"
                onError={() => setFailedPhotoUrl(photoUrl)}
                source={{ uri: photoUrl }}
                style={{ height: avatarSize, width: avatarSize }}
              />
            ) : (
              <Text variant="h4" style={{ color: color.primary.contrastText }}>
                {avatarInitial(user?.displayName, user?.email)}
              </Text>
            )}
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
          {currentStore?.name || enterpriseId ? (
            <Text variant="body2" style={{ color: color.text.secondary }}>
              {t('account.enterprise')} {currentStore?.name || enterpriseId}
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
            <Icon name={soundEnabled ? 'sound-on' : 'sound-off'} color={color.text.secondary} />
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

          <AccountRow
            icon="language"
            label={t('account.language')}
            onPress={() => router.push({ params: { kind: 'language' }, pathname: '/account-select' })}
            value={t(localeLabelKey(locale))}
          />

          <View style={{ backgroundColor: hexAlpha(color.grey['500'], 0.2), height: 1 }} />

          <AccountRow
            icon="theme"
            label={t('account.theme')}
            onPress={() => router.push({ params: { kind: 'theme' }, pathname: '/account-select' })}
            value={scheme === 'dark' ? t('account.theme.dark') : t('account.theme.light')}
          />

          {canSwitchStore ? (
            <>
              <View style={{ backgroundColor: hexAlpha(color.grey['500'], 0.2), height: 1 }} />
              <AccountRow
                icon="store"
                label={t('account.store')}
                onPress={() => router.push({ params: { kind: 'store' }, pathname: '/account-select' })}
                value={currentStore?.name || enterpriseId || '—'}
              />
            </>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

function AccountRow({
  icon,
  label,
  onPress,
  value,
}: {
  icon: 'language' | 'theme' | 'store';
  label: string;
  onPress: () => void;
  value: string;
}) {
  const { color, tokens } = useTheme();
  const unit = tokens.spacing.unit;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        alignItems: 'center',
        flexDirection: 'row',
        gap: unit * 2,
        minHeight: tokens.touch.min,
        paddingHorizontal: unit * 2,
        paddingVertical: unit,
      }}
    >
      <Icon color={color.text.secondary} name={icon} />
      <View style={{ flex: 1 }}>
        <Text variant="subtitle2" style={{ color: color.text.primary }}>
          {label}
        </Text>
        <Text variant="caption" numberOfLines={1} style={{ color: color.text.secondary, marginTop: 2 }}>
          {value}
        </Text>
      </View>
      <Icon color={color.text.secondary} name="chevron-right" size={20} />
    </Pressable>
  );
}
