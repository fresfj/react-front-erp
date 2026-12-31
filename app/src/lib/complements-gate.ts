/**
 * Pure gates for complement groups loading. Fetch failure is not empty-ready.
 */

// ----------------------------------------------------------------------

export type GroupsLoadState = 'loading' | 'ready' | 'error';

export function groupsLoadStateAfterFetch(result: { ok: boolean }): GroupsLoadState {
  return result.ok ? 'ready' : 'error';
}

export function canSelectMenuProduct(groupsState: GroupsLoadState): boolean {
  return groupsState === 'ready';
}

export function canRenderComplementsPicker(input: {
  groupsState: GroupsLoadState;
  productSettled: boolean;
  hasProduct: boolean;
}): boolean {
  return (
    input.groupsState === 'ready' && input.productSettled && input.hasProduct
  );
}
