import type { Product } from 'src/api/firestore/products';

export const POS_CATALOG_IMAGE_CACHE = 'pos-catalog-images-v1';

const DB_NAME = 'pos-catalog-cache-v1';
const STORE_NAME = 'snapshots';

export type PosCatalogCacheStore = {
  read: (enterpriseId: string) => Promise<Product[] | null>;
  write: (enterpriseId: string, products: Product[]) => Promise<void>;
};

export function createMemoryCatalogCache(): PosCatalogCacheStore {
  const map = new Map<string, Product[]>();
  return {
    async read(enterpriseId) {
      return map.get(enterpriseId) ?? null;
    },
    async write(enterpriseId, products) {
      map.set(enterpriseId, products);
    },
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const indexedDbStore: PosCatalogCacheStore = {
  async read(enterpriseId) {
    if (typeof indexedDB === 'undefined') return null;
    let db: IDBDatabase | undefined;
    try {
      const connection = await openDb();
      db = connection;
      return await new Promise<Product[] | null>((resolve, reject) => {
        const tx = connection.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).get(enterpriseId);
        let result: Product[] | null = null;

        request.onsuccess = () => {
          const value = request.result as Product[] | undefined;
          result = value ?? null;
        };
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () =>
          reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
      });
    } finally {
      db?.close();
    }
  },
  async write(enterpriseId, products) {
    if (typeof indexedDB === 'undefined') return;
    let db: IDBDatabase | undefined;
    try {
      const connection = await openDb();
      db = connection;
      await new Promise<void>((resolve, reject) => {
        const tx = connection.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(products, enterpriseId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () =>
          reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
      });
    } finally {
      db?.close();
    }
  },
};

export async function readPosCatalogCache(
  enterpriseId: string,
  store: PosCatalogCacheStore = indexedDbStore
): Promise<Product[] | null> {
  try {
    return await store.read(enterpriseId);
  } catch {
    return null;
  }
}

export async function writePosCatalogCache(
  enterpriseId: string,
  products: Product[],
  store: PosCatalogCacheStore = indexedDbStore
): Promise<void> {
  try {
    await store.write(enterpriseId, products);
  } catch {
    // Cache write must never block POS.
  }
}

export async function prefetchPosCatalogImages(urls: string[]): Promise<void> {
  if (typeof caches === 'undefined') return;
  const unique = Array.from(new Set(urls.filter(Boolean)));
  if (!unique.length) return;

  try {
    const cache = await caches.open(POS_CATALOG_IMAGE_CACHE);
    await Promise.all(
      unique.map(async (url) => {
        const hit = await cache.match(url);
        if (hit) return;
        try {
          const response = await fetch(url, { mode: 'cors' });
          if (response.ok) await cache.put(url, response);
        } catch {
          // Ignore a single image failure.
        }
      })
    );
  } catch {
    // Cache API unavailable.
  }
}
