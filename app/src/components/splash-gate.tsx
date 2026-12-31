import { useEffect } from 'react';
import * as SplashScreen from 'expo-splash-screen';

import { useWaiterSession } from '@/auth/session';

type SplashGateProps = {
  fontsReady: boolean;
};

export function SplashGate({ fontsReady }: SplashGateProps) {
  const { loading } = useWaiterSession();

  useEffect(() => {
    if (fontsReady && !loading) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsReady, loading]);

  return null;
}
