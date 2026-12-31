import { Redirect } from 'expo-router';
import { Image, StyleSheet, View } from 'react-native';
import { tokens } from '@erp/design-tokens';

import { useWaiterSession } from '@/auth/session';

/**
 * Entry point: redirects based on auth state.
 * - Not signed in         → /login
 * - Signed in, blocked    → /blocked
 * - Signed in, has access → /(app)
 */
export default function IndexScreen() {
  const { user, loading, blocked } = useWaiterSession();

  if (loading) {
    return (
      <View style={styles.center}>
        <Image
          source={require('@/assets/images/logo-single.png')}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="logo"
        />
      </View>
    );
  }

  if (!user) {
    return <Redirect href="/login" />;
  }

  if (blocked) {
    return <Redirect href="/blocked" />;
  }

  return <Redirect href="/(app)" />;
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    backgroundColor: tokens.color.primary.main,
    flex: 1,
    justifyContent: 'center',
  },
  logo: {
    height: 76,
    width: 76,
  },
});
