/**
 * Pure formSheet navigation helpers. No React Native imports (vitest-safe).
 */

// ----------------------------------------------------------------------

export type FormSheetNav = {
  canGoBack: () => boolean;
  back: () => void;
  replace: (href: string | { pathname: string; params?: Record<string, string> }) => void;
};

export function dismissFormSheet(nav: FormSheetNav, tableId: string): void {
  if (nav.canGoBack()) {
    nav.back();
    return;
  }
  if (tableId) {
    nav.replace({
      params: { tableId },
      pathname: '/(app)/table/[tableId]',
    });
    return;
  }
  nav.replace('/(app)');
}

export function canSendKitchenOrder(input: {
  sessionId: string;
  sessionResolved: boolean;
  tableLoaded?: boolean;
}): boolean {
  if (input.tableLoaded === false) return false;
  return Boolean(input.sessionId) && input.sessionResolved;
}

export function resolveLiveTableSession<T extends { id: string; tableId: string }>(
  sessions: T[],
  tableId: string,
  sessionId: string
): T | null {
  return sessions.find((row) => row.tableId === tableId && row.id === sessionId) ?? null;
}

export function canClosePreBill(input: {
  tableLoaded: boolean;
  sessionResolved: boolean;
  ordersLoaded: boolean;
  ordersError: boolean;
  productsLoaded: boolean;
  productsError: boolean;
}): boolean {
  return (
    input.tableLoaded &&
    input.sessionResolved &&
    input.ordersLoaded &&
    !input.ordersError &&
    input.productsLoaded &&
    !input.productsError
  );
}

export function hasSheetParams(
  params: { tableId: string; sessionId?: string; productId?: string },
  extra: ('sessionId' | 'productId')[] = []
): boolean {
  if (!params.tableId) return false;
  return extra.every((key) => Boolean(params[key]));
}
