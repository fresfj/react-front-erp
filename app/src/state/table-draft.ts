/**
 * In-memory table draft (cart, notes, active session) keyed by tableId.
 * Survives formSheet routes unmounting the table screen on web.
 * Not persisted to AsyncStorage.
 */

// ----------------------------------------------------------------------

export type DraftComplement = {
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  price: number;
};

export type DraftCartItem = {
  key: string;
  productId: string;
  productName: string;
  productSku: string;
  unit: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  notes?: string;
  complements?: DraftComplement[];
};

export type TableDraft = {
  cart: DraftCartItem[];
  notes: string;
  sessionId: string | null;
};

// ----------------------------------------------------------------------

const EMPTY_DRAFT: TableDraft = {
  cart: [],
  notes: '',
  sessionId: null,
};

const drafts = new Map<string, TableDraft>();
const listeners = new Map<string, Set<() => void>>();

function notify(tableId: string): void {
  listeners.get(tableId)?.forEach((listener) => listener());
}

export function getTableDraft(tableId: string): TableDraft {
  return drafts.get(tableId) ?? EMPTY_DRAFT;
}

export function setTableDraft(tableId: string, patch: Partial<TableDraft>): void {
  const current = getTableDraft(tableId);
  drafts.set(tableId, {
    cart: patch.cart ?? current.cart,
    notes: patch.notes ?? current.notes,
    sessionId: patch.sessionId !== undefined ? patch.sessionId : current.sessionId,
  });
  notify(tableId);
}

export function clearTableDraft(tableId: string): void {
  drafts.delete(tableId);
  notify(tableId);
}

export function clearAllTableDrafts(): void {
  const ids = new Set([...drafts.keys(), ...listeners.keys()]);
  drafts.clear();
  ids.forEach((id) => notify(id));
}

export function shouldClearDraftsOnEnterpriseChange(
  previousEnterpriseId: string | null,
  nextEnterpriseId: string | null
): boolean {
  return Boolean(previousEnterpriseId) && previousEnterpriseId !== nextEnterpriseId;
}

export function prepareTableDraftForSession(tableId: string, sessionId: string): void {
  const current = getTableDraft(tableId);
  if (current.sessionId === sessionId) return;
  setTableDraft(tableId, { cart: [], notes: '', sessionId });
}

export function subscribeTableDraft(tableId: string, listener: () => void): () => void {
  const set = listeners.get(tableId) ?? new Set<() => void>();
  set.add(listener);
  listeners.set(tableId, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(tableId);
  };
}
