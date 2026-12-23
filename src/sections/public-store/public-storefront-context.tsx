import type { ReactNode } from 'react';
import type { PublicStorefront } from 'src/api/firestore/online-orders';

import {
  useRef,
  useMemo,
  useState,
  useEffect,
  useContext,
  useCallback,
  createContext,
} from 'react';

import { getPublicStorefrontCf } from 'src/api/firestore/online-orders';

import { captureUtmFromSearch } from './public-utm';
import { createStorefrontCacheStore } from './public-storefront-cache';
import { preloadPublicStoreImages } from './public-store-image-preloader';

// ----------------------------------------------------------------------

type PublicStorefrontContextValue = {
  getCached: (slug: string) => PublicStorefront | null;
  isStale: (slug: string) => boolean;
  hydrateStore: (slug: string, data: PublicStorefront) => void;
  ensureStore: (slug: string) => Promise<PublicStorefront>;
  refreshStore: (slug: string) => Promise<PublicStorefront>;
  version: number;
};

const PublicStorefrontContext = createContext<PublicStorefrontContextValue | null>(null);

export function PublicStorefrontProvider({ children }: { children: ReactNode }) {
  const cacheRef = useRef<ReturnType<typeof createStorefrontCacheStore> | null>(null);
  if (!cacheRef.current) {
    cacheRef.current = createStorefrontCacheStore(getPublicStorefrontCf);
  }

  const [version, setVersion] = useState(0);

  const getCached = useCallback((slug: string) => cacheRef.current!.get(slug), []);
  const isStale = useCallback((slug: string) => cacheRef.current!.isStale(slug), []);

  const hydrateStore = useCallback((slug: string, data: PublicStorefront) => {
    if (!slug) return;
    const existing = cacheRef.current!.get(slug);
    if (!existing) {
      cacheRef.current!.hydrate(slug, data);
      preloadPublicStoreImages(data);
      setVersion((v) => v + 1);
    }
  }, []);

  const ensureStore = useCallback(async (slug: string) => {
    const existing = cacheRef.current!.get(slug);
    if (existing) return existing;

    const data = await cacheRef.current!.ensure(slug);
    preloadPublicStoreImages(data);
    setVersion((v) => v + 1);
    return data;
  }, []);

  const refreshStore = useCallback(async (slug: string) => {
    const data = await cacheRef.current!.refresh(slug);
    preloadPublicStoreImages(data);
    setVersion((v) => v + 1);
    return data;
  }, []);

  const value = useMemo(
    () => ({
      getCached,
      isStale,
      hydrateStore,
      ensureStore,
      refreshStore,
      version,
    }),
    [getCached, isStale, hydrateStore, ensureStore, refreshStore, version]
  );

  return (
    <PublicStorefrontContext.Provider value={value}>{children}</PublicStorefrontContext.Provider>
  );
}

export function usePublicStorefront(
  slug: string,
  options: { initialStore?: PublicStorefront | null; autoFetch?: boolean } = {}
) {
  const ctx = useContext(PublicStorefrontContext);
  if (!ctx) {
    throw new Error('usePublicStorefront must be used within PublicStorefrontProvider');
  }

  const { initialStore = null, autoFetch = true } = options;
  const cached = slug ? ctx.getCached(slug) : null;
  const store = cached ?? initialStore;

  const [loading, setLoading] = useState<boolean>(() => Boolean(autoFetch && slug && !store));
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!slug || typeof window === 'undefined') return;
    captureUtmFromSearch(
      slug,
      window.location.search,
      typeof document !== 'undefined' ? document.referrer : undefined,
      window.location.hostname
    );
  }, [slug]);

  useEffect(() => {
    if (slug && initialStore && !ctx.getCached(slug)) {
      ctx.hydrateStore(slug, initialStore);
    }
  }, [ctx, initialStore, slug]);

  useEffect(() => {
    if (!autoFetch || !slug) {
      setLoading(false);
      return undefined;
    }

    if (ctx.getCached(slug)) {
      setLoading(false);
      setError(null);
      if (ctx.isStale(slug)) {
        ctx.refreshStore(slug).catch(() => undefined);
      }
      return undefined;
    }

    let active = true;
    setLoading(true);
    setError(null);

    ctx
      .ensureStore(slug)
      .then(() => {
        if (!active) return;
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [autoFetch, ctx, slug]);

  const refreshStorefront = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!slug) return null;
      if (!silent && !ctx.getCached(slug)) {
        setLoading(true);
      }
      setError(null);
      try {
        const data = await ctx.refreshStore(slug);
        return data;
      } catch (err) {
        setError(err);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [ctx, slug]
  );

  const ensureStorefront = useCallback(
    () => (slug ? ctx.ensureStore(slug) : Promise.resolve(null)),
    [ctx, slug]
  );

  return {
    store,
    loading: loading && !store,
    error,
    refreshStorefront,
    ensureStorefront,
  };
}
