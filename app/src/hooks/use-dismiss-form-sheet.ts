import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import type { Href } from 'expo-router';

import { dismissFormSheet } from '@/lib/form-sheet-nav';

// ----------------------------------------------------------------------

export function useDismissFormSheet(tableId: string) {
  const router = useRouter();

  return useCallback(() => {
    dismissFormSheet(
      {
        back: () => {
          router.back();
        },
        canGoBack: () => router.canGoBack(),
        replace: (href) => {
          router.replace(href as Href);
        },
      },
      tableId
    );
  }, [router, tableId]);
}
