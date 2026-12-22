import type { PublicStorefront } from 'src/api/firestore/online-orders';

import { vi, it, expect, describe, beforeEach } from 'vitest';

import { createStorefrontCacheStore } from '../public-storefront-cache';

// ----------------------------------------------------------------------

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function makeStore(slug: string): PublicStorefront {
  return {
    storeName: `Loja ${slug}`,
    isOpen: true,
    acceptDelivery: true,
    acceptPickup: true,
    deliveryFee: 0,
    minOrderAmount: 0,
    estimatedMinutes: 25,
    acceptOnlinePix: false,
    paymentMethodsOnDelivery: ['cash'],
    products: [],
  };
}

describe('createStorefrontCacheStore', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('busca apenas uma vez por slug e reaproveita o cache em chamadas subsequentes', async () => {
    const fetcher = vi.fn(async (slug: string) => makeStore(slug));
    const cache = createStorefrontCacheStore(fetcher);

    const first = await cache.ensure('super-acai');
    const second = await cache.ensure('super-acai');

    expect(first.storeName).toBe('Loja super-acai');
    expect(second).toBe(first);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cache.get('super-acai')).toBe(first);
  });

  it('deduplica chamadas concorrentes para o mesmo slug', async () => {
    const resolvers: Array<(value: PublicStorefront) => void> = [];
    const fetcher = vi.fn(
      () =>
        new Promise<PublicStorefront>((resolve) => {
          resolvers.push(resolve);
        })
    );
    const cache = createStorefrontCacheStore(fetcher);

    const p1 = cache.ensure('super-acai');
    const p2 = cache.ensure('super-acai');

    expect(fetcher).toHaveBeenCalledTimes(1);
    resolvers[0]?.(makeStore('super-acai'));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(r2);
  });

  it('permite hidratar manualmente sem disparar novo fetch', async () => {
    const fetcher = vi.fn(async (slug: string) => makeStore(slug));
    const cache = createStorefrontCacheStore(fetcher);
    const hydrated = makeStore('super-acai');

    cache.hydrate('super-acai', hydrated);
    const res = await cache.ensure('super-acai');

    expect(res).toBe(hydrated);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('hidrata imediatamente do localStorage dentro do TTL stale e marca isStale corretamente', async () => {
    let now = 1_000_000;
    const fetcher = vi.fn(async (slug: string) => makeStore(slug));

    const firstCache = createStorefrontCacheStore(fetcher, {
      now: () => now,
      freshTtlMs: 60_000,
      staleTtlMs: 600_000,
    });
    await firstCache.ensure('super-acai');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(firstCache.isStale('super-acai')).toBe(false);

    now += 120_000;
    const secondCache = createStorefrontCacheStore(fetcher, {
      now: () => now,
      freshTtlMs: 60_000,
      staleTtlMs: 600_000,
    });

    const cached = secondCache.get('super-acai');
    expect(cached?.storeName).toBe('Loja super-acai');
    expect(secondCache.isStale('super-acai')).toBe(true);
  });

  it('descarta snapshot expirado além do TTL stale', async () => {
    let now = 1_000_000;
    const fetcher = vi.fn(async (slug: string) => makeStore(slug));

    const firstCache = createStorefrontCacheStore(fetcher, {
      now: () => now,
      freshTtlMs: 60_000,
      staleTtlMs: 300_000,
    });
    await firstCache.ensure('super-acai');

    now += 400_000;
    const secondCache = createStorefrontCacheStore(fetcher, {
      now: () => now,
      freshTtlMs: 60_000,
      staleTtlMs: 300_000,
    });

    expect(secondCache.get('super-acai')).toBeNull();
  });
});
