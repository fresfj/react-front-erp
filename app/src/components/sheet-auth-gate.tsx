import type { ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect } from 'expo-router';

import { useWaiterSession } from '@/auth/session';
import { useTheme } from '@/hooks/use-theme';

// ----------------------------------------------------------------------

export function SheetAuthGate({ children }: { children: ReactNode }) {
  const { blocked, loading, user } = useWaiterSession();
  const { color } = useTheme();

  if (loading) {
    return (
      <View style={{ alignItems: 'center', flex: 1, justifyContent: 'center' }}>
        <ActivityIndicator color={color.primary.main} size="large" />
      </View>
    );
  }

  if (!user) {
    return <Redirect href="/login" />;
  }

  if (blocked) {
    return <Redirect href="/blocked" />;
  }

  return children;
}
