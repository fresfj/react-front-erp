import type { PublicStorefront } from 'src/api/firestore/online-orders';

// ----------------------------------------------------------------------

export type StorefrontFetcher = (slug: string) => Promise<PublicStorefront>;

export type StorefrontCacheOptions = {
  freshTtlMs?: number;
  staleTtlMs?: number;
  now?: () => number;
};

type CachedRecord = {
  data: PublicStorefront;
  savedAt: number;
};

const DEFAULT_FRESH_TTL_MS = 2 * 60 * 1000; // 2 minutos
const DEFAULT_STALE_TTL_MS = 30 * 60 * 1000; // 30 minutos
const STORAGE_KEY = (slug: string) => `onlineStore:storefrontSnapshot:v1:${slug}`;

function getLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
  } catch {
    return null;
  }
  return null;
}

function readFromStorage(slug: string, now: number, staleTtlMs: number): CachedRecord | null {
  const storage = getLocalStorage();
  if (!slug || !storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedRecord>;
    if (!parsed?.data || typeof parsed.savedAt !== 'number') return null;
    if (now - parsed.savedAt > staleTtlMs) {
      storage.removeItem(STORAGE_KEY(slug));
      return null;
    }
    return { data: parsed.data, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

function writeToStorage(slug: string, record: CachedRecord): void {
  const storage = getLocalStorage();
  if (!slug || !storage) return;
  try {
    storage.setItem(STORAGE_KEY(slug), JSON.stringify(record));
  } catch {
    // ignore quota/private storage errors
  }
}

export function createStorefrontCacheStore(
  fetcher: StorefrontFetcher,
  options: StorefrontCacheOptions = {}
) {
  const freshTtlMs = options.freshTtlMs ?? DEFAULT_FRESH_TTL_MS;
  const staleTtlMs = options.staleTtlMs ?? DEFAULT_STALE_TTL_MS;
  const nowFn = options.now ?? (() => Date.now());

  const bySlug = new Map<string, CachedRecord>();
  const inFlight = new Map<string, Promise<PublicStorefront>>();

  const getRecord = (slug: string): CachedRecord | null => {
    const mem = bySlug.get(slug);
    if (mem) return mem;

    const persisted = readFromStorage(slug, nowFn(), staleTtlMs);
    if (persisted) {
      bySlug.set(slug, persisted);
      return persisted;
    }
    return null;
  };

  const get = (slug: string): PublicStorefront | null => getRecord(slug)?.data ?? null;

  const isStale = (slug: string): boolean => {
    const record = getRecord(slug);
    if (!record) return true;
    return nowFn() - record.savedAt >= freshTtlMs;
  };

  const hydrate = (slug: string, data: PublicStorefront): void => {
    if (!slug) return;
    const record: CachedRecord = { data, savedAt: nowFn() };
    bySlug.set(slug, record);
    writeToStorage(slug, record);
  };

  const fetchFresh = (slug: string): Promise<PublicStorefront> => {
    const running = inFlight.get(slug);
    if (running) return running;

    const promise = fetcher(slug)
      .then((data) => {
        const record: CachedRecord = { data, savedAt: nowFn() };
        bySlug.set(slug, record);
        writeToStorage(slug, record);
        return data;
      })
      .finally(() => {
        inFlight.delete(slug);
      });

    inFlight.set(slug, promise);
    return promise;
  };

  const ensure = (slug: string): Promise<PublicStorefront> => {
    const record = getRecord(slug);
    if (record) return Promise.resolve(record.data);
    return fetchFresh(slug);
  };

  return {
    get,
    isStale,
    hydrate,
    ensure,
    refresh: fetchFresh,
  };
}
