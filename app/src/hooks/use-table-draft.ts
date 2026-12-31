import { useSyncExternalStore } from 'react';

import { getTableDraft, subscribeTableDraft } from '@/state/table-draft';

// ----------------------------------------------------------------------

export function useTableDraft(tableId: string) {
  return useSyncExternalStore(
    (onStoreChange) => subscribeTableDraft(tableId, onStoreChange),
    () => getTableDraft(tableId),
    () => getTableDraft(tableId)
  );
}
