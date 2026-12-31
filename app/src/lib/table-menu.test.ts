import { describe, expect, it } from 'vitest';

import {
  canSelectLiveMenuProducts,
  productsAfterCacheRace,
  productsForTableClose,
  productsLoadStateAfterFetch,
  shouldApplyCachedList,
  tableMenuProducts,
} from './table-menu';

const combo = {
  id: 'combo-1',
  name: 'Combo',
  sku: 'CMB',
  unit: 'un',
  type: 'finished' as const,
  active: true,
  isCombo: true,
  comboItems: [{ productId: 'raw-1', productName: 'Açaí bruto', qty: 1 }],
};

const raw = {
  id: 'raw-1',
  name: 'Açaí bruto',
  sku: 'RAW',
  unit: 'kg',
  type: 'raw' as const,
  active: true,
  costPrice: 8,
};

describe('productsForTableClose', () => {
  it('keeps the live listActiveProducts rows, including raw combo components', () => {
    const live = [combo, raw];
    expect(productsForTableClose(live)).toEqual(live);
    expect(
      tableMenuProducts(live as Parameters<typeof tableMenuProducts>[0]).map((row) => row.id)
    ).toEqual(['combo-1']);
  });
});

describe('productsLoadStateAfterFetch', () => {
  it('does not treat a failed live fetch as ready, even if cache hydrated', () => {
    expect(productsLoadStateAfterFetch({ ok: false })).toBe('error');
    expect(canSelectLiveMenuProducts('error')).toBe(false);
    expect(canSelectLiveMenuProducts('loading')).toBe(false);
  });

  it('marks products ready only after a successful live fetch', () => {
    expect(productsLoadStateAfterFetch({ ok: true })).toBe('ready');
    expect(canSelectLiveMenuProducts('ready')).toBe(true);
  });
});

describe('productsAfterCacheRace', () => {
  it('late cache write cannot replace the live close list', () => {
    const live = [{ id: 'live-1' }];
    const cached: { id: string }[] = [];
    expect(shouldApplyCachedList(true)).toBe(false);
    expect(
      productsAfterCacheRace({
        liveSettled: true,
        current: live,
        cached,
      })
    ).toEqual(live);
  });

  it('allows cache hydration only before the live fetch settles', () => {
    const cached = [{ id: 'cache-1' }];
    expect(shouldApplyCachedList(false)).toBe(true);
    expect(
      productsAfterCacheRace({
        liveSettled: false,
        current: [],
        cached,
      })
    ).toEqual(cached);
  });
});
