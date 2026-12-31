import { describe, expect, it } from 'vitest';

import {
  canRenderComplementsPicker,
  canSelectMenuProduct,
  groupsLoadStateAfterFetch,
} from './complements-gate';

describe('canRenderComplementsPicker', () => {
  it('stays blocked while groups are unknown even if product cache hydrated', () => {
    expect(
      canRenderComplementsPicker({
        groupsState: 'loading',
        productSettled: false,
        hasProduct: true,
      })
    ).toBe(false);
  });

  it('renders only after groups succeed and product fetch settles', () => {
    expect(
      canRenderComplementsPicker({
        groupsState: 'ready',
        productSettled: true,
        hasProduct: true,
      })
    ).toBe(true);
  });
});

describe('groupsLoadStateAfterFetch', () => {
  it('does not treat fetch failure as empty-ready', () => {
    expect(groupsLoadStateAfterFetch({ ok: false })).toBe('error');
    expect(canSelectMenuProduct('error')).toBe(false);
    expect(canSelectMenuProduct('loading')).toBe(false);
  });

  it('marks groups ready only after a successful fetch', () => {
    expect(groupsLoadStateAfterFetch({ ok: true })).toBe('ready');
    expect(canSelectMenuProduct('ready')).toBe(true);
  });
});
