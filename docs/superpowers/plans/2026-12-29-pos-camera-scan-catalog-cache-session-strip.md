# PDV Camera Scan, Catalog Cache, Session Strip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add camera barcode scanning, catalog disk cache with press+beep, and a hideable session sales strip on `/dashboard/pos` and `/pos/terminal`.

**Architecture:** Isolated POS units under `src/sections/pos/`. `PosCheckoutView` keeps cart, FIFO, and payments. Lookup/debounce, session totals, and catalog cache are pure/TDD modules. Camera uses `BarcodeDetector` when present and `@zxing/browser` otherwise.

**Tech Stack:** React 18, MUI 5, Vitest, IndexedDB, Cache API, Web Audio, `@zxing/browser`, i18n `common.json` pt/en/es.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-29-pos-camera-scan-catalog-cache-session-strip-design.md`
- Routes: `/dashboard/pos` and `/pos/terminal` (`PosCheckoutView`)
- Scan destination: add to cart immediately AND show in modal list; **Pronto** only closes the modal
- Complements: if no cart line for that `productId`, open complements dialog; if a line exists, +1 on the most recent line of that product with its saved `complements`/`notes`; cancel adds nothing
- Unknown code: error beep, toast with the code, camera continues
- Same camera code: accept again only after the code leaves the lens OR after 1500 ms
- Devices: iPhone, Android, PC. `BarcodeDetector` when available; else `@zxing/browser`
- Session strip: count and total of `completed` sales of the open session, channels `pos` + `online` + `table`. No opening balance, no drawer cash
- Eye: values hidden by default; preference in `localStorage` key `pos.sessionStrip.visible` (`0` default / `1`)
- Cache: IndexedDB product snapshot + Cache API images (`pos-catalog-images-v1`); stale-while-revalidate
- Layout: **Escanear** beside **Catálogo**; session strip above the barcode field
- Catalog tile press: `translateY(3px) scale(0.97)` + inset shadow; release ~150 ms
- Success beep on every product add (catalog, Enter, camera, modal +)
- Error beep only for unknown barcode
- Camera formats: `ean_13`, `ean_8`, `upc_a`, `upc_e`, `code_128`, `code_39`
- i18n keys under `pos.*` in `src/locales/langs/{pt,en,es}/common.json`
- Before finishing any `.ts`/`.tsx`: `./node_modules/.bin/eslint --fix` + `./node_modules/.bin/eslint --max-warnings=0` on touched files + `./node_modules/.bin/tsc --noEmit`
- After adding `@zxing/browser`: `yarn check:amplify`
- Do not change tables, kitchen, public store, sales list, or cash close flow
- Do not show drawer cash on the POS strip

## File map

| File | Responsibility |
|------|----------------|
| `src/sections/pos/pos-barcode-lookup.ts` | Normalize, match EAN/SKU, camera repeat gate |
| `src/sections/pos/pos-barcode-lookup.test.ts` | Lookup + debounce tests |
| `src/sections/pos/pos-session-sales.ts` | Session sale filter, totals, eye preference helpers |
| `src/sections/pos/pos-session-sales.test.ts` | Session totals tests |
| `src/sections/pos/pos-catalog-cache.ts` | IndexedDB snapshot + image prefetch |
| `src/sections/pos/pos-catalog-cache.test.ts` | Snapshot hydrate/replace tests |
| `src/sections/pos/pos-scan-audio.ts` | Success/error beeps + unlock |
| `src/sections/pos/pos-session-sales-strip.tsx` | Eye strip UI |
| `src/sections/pos/pos-barcode-scan-dialog.tsx` | Camera modal bound to cart |
| `src/sections/pos/product-list-dialog.tsx` | `keepMounted`, press effect |
| `src/sections/pos/view/pos-checkout-view.tsx` | Wire cache, beep, scan, strip, complements for scan |
| `src/locales/langs/{pt,en,es}/common.json` | New POS strings |
| `package.json` / `yarn.lock` | `@zxing/browser` |

---

### Task 1: Barcode lookup and camera repeat gate (TDD)

**Files:**
- Create: `src/sections/pos/pos-barcode-lookup.ts`
- Create: `src/sections/pos/pos-barcode-lookup.test.ts`

**Interfaces:**
- Consumes: `Product` from `src/api/firestore/products`
- Produces:
  - `SCAN_REPEAT_MS = 1500`
  - `normalizeBarcode(raw: string): string`
  - `findProductByBarcode(products: Product[], raw: string): Product | null`
  - `ScanGate = { lastCode: string | null; lastAcceptedAt: number; present: boolean }`
  - `createScanGate(): ScanGate`
  - `markScanAbsent(gate: ScanGate): ScanGate`
  - `shouldAcceptScan(gate: ScanGate, code: string, now: number): { accept: boolean; next: ScanGate }`

- [ ] **Step 1: Write the failing test**

Create `src/sections/pos/pos-barcode-lookup.test.ts`:

```ts
import type { Product } from 'src/api/firestore/products';

import { it, expect, describe } from 'vitest';

import {
  createScanGate,
  markScanAbsent,
  SCAN_REPEAT_MS,
  normalizeBarcode,
  shouldAcceptScan,
  findProductByBarcode,
} from './pos-barcode-lookup';

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 'p1',
    name: 'Açaí',
    sku: 'ACAI-1',
    type: 'finished',
    unit: 'UN',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('normalizeBarcode', () => {
  it('trims whitespace', () => {
    expect(normalizeBarcode('  789123  ')).toBe('789123');
  });
});

describe('findProductByBarcode', () => {
  const products = [
    makeProduct({ id: 'p1', sku: 'ACAI-1', ean: '7891000100103' }),
    makeProduct({ id: 'p2', sku: 'SKU-Z', ean: undefined, active: false }),
    makeProduct({ id: 'p3', sku: 'Cafe-200', ean: '123' }),
  ];

  it('matches EAN digits', () => {
    expect(findProductByBarcode(products, ' 7891000100103 ')?.id).toBe('p1');
  });

  it('matches SKU case-insensitively', () => {
    expect(findProductByBarcode(products, 'cafe-200')?.id).toBe('p3');
  });

  it('ignores inactive products', () => {
    expect(findProductByBarcode(products, 'SKU-Z')).toBeNull();
  });

  it('returns null for empty code', () => {
    expect(findProductByBarcode(products, '   ')).toBeNull();
  });
});

describe('shouldAcceptScan', () => {
  it('accepts the first read', () => {
    const gate = createScanGate();
    const result = shouldAcceptScan(gate, '789', 1000);
    expect(result.accept).toBe(true);
    expect(result.next.lastCode).toBe('789');
  });

  it('rejects the same code while it stays in view before 1500ms', () => {
    const first = shouldAcceptScan(createScanGate(), '789', 1000);
    const second = shouldAcceptScan(first.next, '789', 1000 + SCAN_REPEAT_MS - 1);
    expect(second.accept).toBe(false);
  });

  it('accepts the same code after 1500ms even if still in view', () => {
    const first = shouldAcceptScan(createScanGate(), '789', 1000);
    const second = shouldAcceptScan(first.next, '789', 1000 + SCAN_REPEAT_MS);
    expect(second.accept).toBe(true);
  });

  it('accepts the same code after it leaves the lens', () => {
    const first = shouldAcceptScan(createScanGate(), '789', 1000);
    const absent = markScanAbsent(first.next);
    const second = shouldAcceptScan(absent, '789', 1100);
    expect(second.accept).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run src/sections/pos/pos-barcode-lookup.test.ts`

Expected: FAIL with cannot find module `./pos-barcode-lookup`

- [ ] **Step 3: Write minimal implementation**

Create `src/sections/pos/pos-barcode-lookup.ts`:

```ts
import type { Product } from 'src/api/firestore/products';

export const SCAN_REPEAT_MS = 1500;

export type ScanGate = {
  lastCode: string | null;
  lastAcceptedAt: number;
  present: boolean;
};

export function createScanGate(): ScanGate {
  return { lastCode: null, lastAcceptedAt: 0, present: false };
}

export function normalizeBarcode(raw: string): string {
  return raw.trim();
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

export function findProductByBarcode(products: Product[], raw: string): Product | null {
  const code = normalizeBarcode(raw);
  if (!code) return null;

  const codeDigits = digitsOnly(code);
  const codeLower = code.toLowerCase();

  return (
    products.find((product) => {
      if (!product.active) return false;
      if (product.sku.trim().toLowerCase() === codeLower) return true;
      if (!product.ean) return false;
      const ean = product.ean.trim();
      if (ean.toLowerCase() === codeLower) return true;
      return Boolean(codeDigits) && digitsOnly(ean) === codeDigits;
    }) ?? null
  );
}

export function markScanAbsent(gate: ScanGate): ScanGate {
  return { ...gate, present: false };
}

export function shouldAcceptScan(
  gate: ScanGate,
  code: string,
  now: number
): { accept: boolean; next: ScanGate } {
  const normalized = normalizeBarcode(code);
  if (!normalized) {
    return { accept: false, next: gate };
  }

  const sameContinuous =
    gate.present &&
    gate.lastCode === normalized &&
    now - gate.lastAcceptedAt < SCAN_REPEAT_MS;

  if (sameContinuous) {
    return { accept: false, next: { ...gate, present: true } };
  }

  return {
    accept: true,
    next: { lastCode: normalized, lastAcceptedAt: now, present: true },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run src/sections/pos/pos-barcode-lookup.test.ts`

Expected: PASS

- [ ] **Step 5: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/pos/pos-barcode-lookup.ts src/sections/pos/pos-barcode-lookup.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/pos-barcode-lookup.ts src/sections/pos/pos-barcode-lookup.test.ts
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 6: Commit**

```bash
git add src/sections/pos/pos-barcode-lookup.ts src/sections/pos/pos-barcode-lookup.test.ts
git commit -m "$(cat <<'EOF'
feat(pos): add barcode lookup and camera repeat gate

EOF
)"
```

---

### Task 2: Session sales totals (TDD)

**Files:**
- Create: `src/sections/pos/pos-session-sales.ts`
- Create: `src/sections/pos/pos-session-sales.test.ts`

**Interfaces:**
- Consumes: `Sale` from `src/api/firestore/sales`; `CashSession` from `src/api/firestore/cash-sessions`
- Produces:
  - `POS_SESSION_STRIP_KEY = 'pos.sessionStrip.visible'`
  - `saleBelongsToOpenSession(sale: Pick<Sale, 'status' | 'cashSessionId' | 'createdAt'>, session: Pick<CashSession, 'id' | 'openedAt'>): boolean`
  - `summarizeSessionSales(sales: Array<Pick<Sale, 'status' | 'cashSessionId' | 'createdAt' | 'total' | 'channel'>>, session: Pick<CashSession, 'id' | 'openedAt'> | null): { count: number; total: number }`
  - `readSessionStripVisible(): boolean`
  - `writeSessionStripVisible(visible: boolean): void`

- [ ] **Step 1: Write the failing test**

Create `src/sections/pos/pos-session-sales.test.ts`:

```ts
import { it, expect, describe } from 'vitest';

import { summarizeSessionSales, saleBelongsToOpenSession } from './pos-session-sales';

const session = { id: 'cash-1', openedAt: '2026-12-29T10:00:00.000Z' };

describe('saleBelongsToOpenSession', () => {
  it('includes completed sale with matching cashSessionId', () => {
    expect(
      saleBelongsToOpenSession(
        { status: 'completed', cashSessionId: 'cash-1', createdAt: '2026-12-29T11:00:00.000Z' },
        session
      )
    ).toBe(true);
  });

  it('includes completed sale without cashSessionId created after open', () => {
    expect(
      saleBelongsToOpenSession(
        { status: 'completed', createdAt: '2026-12-29T11:00:00.000Z' },
        session
      )
    ).toBe(true);
  });

  it('excludes cancelled sales', () => {
    expect(
      saleBelongsToOpenSession(
        { status: 'cancelled', cashSessionId: 'cash-1', createdAt: '2026-12-29T11:00:00.000Z' },
        session
      )
    ).toBe(false);
  });
});

describe('summarizeSessionSales', () => {
  it('counts pos, online and table completed sales and sums totals', () => {
    const summary = summarizeSessionSales(
      [
        {
          status: 'completed',
          cashSessionId: 'cash-1',
          createdAt: '2026-12-29T11:00:00.000Z',
          total: 10,
          channel: 'pos',
        },
        {
          status: 'completed',
          cashSessionId: 'cash-1',
          createdAt: '2026-12-29T11:05:00.000Z',
          total: 20,
          channel: 'online',
        },
        {
          status: 'completed',
          cashSessionId: 'cash-1',
          createdAt: '2026-12-29T11:10:00.000Z',
          total: 5,
          channel: 'table',
        },
        {
          status: 'cancelled',
          cashSessionId: 'cash-1',
          createdAt: '2026-12-29T11:15:00.000Z',
          total: 99,
          channel: 'pos',
        },
        {
          status: 'completed',
          cashSessionId: 'cash-other',
          createdAt: '2026-12-29T11:20:00.000Z',
          total: 50,
          channel: 'pos',
        },
      ],
      session
    );

    expect(summary).toEqual({ count: 3, total: 35 });
  });

  it('returns zeros when session is null', () => {
    expect(summarizeSessionSales([], null)).toEqual({ count: 0, total: 0 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run src/sections/pos/pos-session-sales.test.ts`

Expected: FAIL with cannot find module `./pos-session-sales`

- [ ] **Step 3: Write minimal implementation**

Create `src/sections/pos/pos-session-sales.ts`:

```ts
import type { Sale } from 'src/api/firestore/sales';
import type { CashSession } from 'src/api/firestore/cash-sessions';

export const POS_SESSION_STRIP_KEY = 'pos.sessionStrip.visible';

type SessionSale = Pick<Sale, 'status' | 'cashSessionId' | 'createdAt' | 'total'> & {
  channel?: Sale['channel'];
};

export function saleBelongsToOpenSession(
  sale: Pick<Sale, 'status' | 'cashSessionId' | 'createdAt'>,
  session: Pick<CashSession, 'id' | 'openedAt'>
): boolean {
  if (sale.status !== 'completed') return false;
  if (sale.cashSessionId === session.id) return true;
  return !sale.cashSessionId && sale.createdAt >= session.openedAt;
}

export function summarizeSessionSales(
  sales: SessionSale[],
  session: Pick<CashSession, 'id' | 'openedAt'> | null
): { count: number; total: number } {
  if (!session) return { count: 0, total: 0 };

  return sales.reduce(
    (acc, sale) => {
      if (!saleBelongsToOpenSession(sale, session)) return acc;
      return { count: acc.count + 1, total: acc.total + Number(sale.total || 0) };
    },
    { count: 0, total: 0 }
  );
}

export function readSessionStripVisible(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(POS_SESSION_STRIP_KEY) === '1';
}

export function writeSessionStripVisible(visible: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(POS_SESSION_STRIP_KEY, visible ? '1' : '0');
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run src/sections/pos/pos-session-sales.test.ts`

Expected: PASS

- [ ] **Step 5: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/pos/pos-session-sales.ts src/sections/pos/pos-session-sales.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/pos-session-sales.ts src/sections/pos/pos-session-sales.test.ts
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 6: Commit**

```bash
git add src/sections/pos/pos-session-sales.ts src/sections/pos/pos-session-sales.test.ts
git commit -m "$(cat <<'EOF'
feat(pos): summarize open-session sales for the PDV strip

EOF
)"
```

---

### Task 3: Catalog snapshot cache (TDD)

**Files:**
- Create: `src/sections/pos/pos-catalog-cache.ts`
- Create: `src/sections/pos/pos-catalog-cache.test.ts`

**Interfaces:**
- Consumes: `Product` from `src/api/firestore/products`
- Produces:
  - `POS_CATALOG_IMAGE_CACHE = 'pos-catalog-images-v1'`
  - `PosCatalogCacheStore` with `read(enterpriseId: string): Promise<Product[] | null>` and `write(enterpriseId: string, products: Product[]): Promise<void>`
  - `createMemoryCatalogCache(): PosCatalogCacheStore`
  - `readPosCatalogCache(enterpriseId: string, store?: PosCatalogCacheStore): Promise<Product[] | null>`
  - `writePosCatalogCache(enterpriseId: string, products: Product[], store?: PosCatalogCacheStore): Promise<void>`
  - `prefetchPosCatalogImages(urls: string[]): Promise<void>`

- [ ] **Step 1: Write the failing test**

Create `src/sections/pos/pos-catalog-cache.test.ts`:

```ts
import type { Product } from 'src/api/firestore/products';

import { it, expect, describe } from 'vitest';

import {
  readPosCatalogCache,
  writePosCatalogCache,
  createMemoryCatalogCache,
} from './pos-catalog-cache';

const product: Product = {
  id: 'p1',
  name: 'Açaí',
  sku: 'ACAI-1',
  type: 'finished',
  unit: 'UN',
  active: true,
  imageUrl: 'https://example.com/a.png',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('pos catalog cache', () => {
  it('returns null when snapshot is missing', async () => {
    const store = createMemoryCatalogCache();
    await expect(readPosCatalogCache('ent-1', store)).resolves.toBeNull();
  });

  it('hydrates the last written snapshot', async () => {
    const store = createMemoryCatalogCache();
    await writePosCatalogCache('ent-1', [product], store);
    await expect(readPosCatalogCache('ent-1', store)).resolves.toEqual([product]);
  });

  it('replaces the snapshot on rewrite', async () => {
    const store = createMemoryCatalogCache();
    await writePosCatalogCache('ent-1', [product], store);
    const next = { ...product, name: 'Açaí 500ml' };
    await writePosCatalogCache('ent-1', [next], store);
    await expect(readPosCatalogCache('ent-1', store)).resolves.toEqual([next]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run src/sections/pos/pos-catalog-cache.test.ts`

Expected: FAIL with cannot find module `./pos-catalog-cache`

- [ ] **Step 3: Write minimal implementation**

Create `src/sections/pos/pos-catalog-cache.ts`:

```ts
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
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).get(enterpriseId);
      request.onsuccess = () => {
        const value = request.result as Product[] | undefined;
        resolve(value ?? null);
      };
      request.onerror = () => reject(request.error);
    });
  },
  async write(enterpriseId, products) {
    if (typeof indexedDB === 'undefined') return;
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(products, enterpriseId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run src/sections/pos/pos-catalog-cache.test.ts`

Expected: PASS

- [ ] **Step 5: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/pos/pos-catalog-cache.ts src/sections/pos/pos-catalog-cache.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/pos-catalog-cache.ts src/sections/pos/pos-catalog-cache.test.ts
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 6: Commit**

```bash
git add src/sections/pos/pos-catalog-cache.ts src/sections/pos/pos-catalog-cache.test.ts
git commit -m "$(cat <<'EOF'
feat(pos): cache PDV catalog products on device

EOF
)"
```

---

### Task 4: Scan audio helper

**Files:**
- Create: `src/sections/pos/pos-scan-audio.ts`

**Interfaces:**
- Consumes: browser `AudioContext`
- Produces:
  - `unlockPosScanAudio(): void`
  - `playPosScanSuccess(): void`
  - `playPosScanError(): void`

- [ ] **Step 1: Create the audio helper**

Create `src/sections/pos/pos-scan-audio.ts`:

```ts
let sharedCtx: AudioContext | null = null;

function getCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function getCtx(): AudioContext | null {
  if (sharedCtx) return sharedCtx;
  const Ctor = getCtor();
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
    return sharedCtx;
  } catch {
    return null;
  }
}

export function unlockPosScanAudio(): void {
  const ctx = getCtx();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function beep(frequency: number, durationSec: number, gainValue: number) {
  const ctx = getCtx();
  if (!ctx) return;
  unlockPosScanAudio();
  try {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = frequency;
    gain.gain.value = gainValue;
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    oscillator.start(now);
    oscillator.stop(now + durationSec);
  } catch {
    // Browser blocked audio; sale flow continues.
  }
}

export function playPosScanSuccess(): void {
  beep(1320, 0.12, 0.05);
}

export function playPosScanError(): void {
  beep(220, 0.18, 0.06);
}
```

- [ ] **Step 2: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/pos/pos-scan-audio.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/pos-scan-audio.ts
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 3: Commit**

```bash
git add src/sections/pos/pos-scan-audio.ts
git commit -m "$(cat <<'EOF'
feat(pos): add success and error scan beeps

EOF
)"
```

---

### Task 5: i18n strings

**Files:**
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Produces keys under `pos`: `scanButton`, `scanTitle`, `scanHint`, `scanManualPlaceholder`, `scanUse`, `scanItems`, `scanClearAll`, `scanClearConfirm`, `scanEmpty`, `scanTotalItems`, `scanTotalAmount`, `scanDone`, `scanUnknown`, `scanCameraError`, `sessionSalesCount`, `sessionSalesTotal`, `sessionClosed`, `sessionShow`, `sessionHide`, `catalogCacheStale`

- [ ] **Step 1: Add Portuguese keys inside `"pos"` after `"closeCatalog"`**

```json
    "scanButton": "Escanear",
    "scanTitle": "Escanear para o cupom",
    "scanHint": "Cada leitura entra neste cupom. Leitor USB ou Bluetooth continua válido.",
    "scanManualPlaceholder": "Digite ou leia o código",
    "scanUse": "Usar",
    "scanItems": "Itens ({{count}})",
    "scanClearAll": "Limpar tudo",
    "scanClearConfirm": "Limpar todos os itens deste cupom?",
    "scanEmpty": "Leia um produto — nome e preço aparecem aqui.",
    "scanTotalItems": "Total itens",
    "scanTotalAmount": "Total",
    "scanDone": "Pronto — voltar ao caixa",
    "scanUnknown": "Código {{code}} não encontrado",
    "scanCameraError": "Não foi possível usar a câmera. Digite o código ou use o leitor USB.",
    "sessionSalesCount": "Vendas da sessão",
    "sessionSalesTotal": "Total vendido",
    "sessionClosed": "Caixa fechado",
    "sessionShow": "Mostrar valores da sessão",
    "sessionHide": "Ocultar valores da sessão",
    "catalogCacheStale": "Catálogo em cache. Atualizando em segundo plano.",
```

- [ ] **Step 2: Add English keys at the same place**

```json
    "scanButton": "Scan",
    "scanTitle": "Scan to bill",
    "scanHint": "Scanned products are added to this bill. A USB or Bluetooth scanner still works.",
    "scanManualPlaceholder": "Type or scan barcode number",
    "scanUse": "Use",
    "scanItems": "Items ({{count}})",
    "scanClearAll": "Clear all",
    "scanClearConfirm": "Clear every item from this bill?",
    "scanEmpty": "Scan a product — name and price appear here.",
    "scanTotalItems": "Total items",
    "scanTotalAmount": "Total amount",
    "scanDone": "Done — go to bill",
    "scanUnknown": "Code {{code}} not found",
    "scanCameraError": "Could not use the camera. Type the code or use a USB scanner.",
    "sessionSalesCount": "Session sales",
    "sessionSalesTotal": "Total sold",
    "sessionClosed": "Cash drawer closed",
    "sessionShow": "Show session totals",
    "sessionHide": "Hide session totals",
    "catalogCacheStale": "Showing cached catalog. Refreshing in the background.",
```

- [ ] **Step 3: Add Spanish keys at the same place**

```json
    "scanButton": "Escanear",
    "scanTitle": "Escanear para el ticket",
    "scanHint": "Cada lectura entra en este ticket. El lector USB o Bluetooth sigue válido.",
    "scanManualPlaceholder": "Escriba o lea el código",
    "scanUse": "Usar",
    "scanItems": "Ítems ({{count}})",
    "scanClearAll": "Limpiar todo",
    "scanClearConfirm": "¿Limpiar todos los ítems de este ticket?",
    "scanEmpty": "Lea un producto — nombre y precio aparecen aquí.",
    "scanTotalItems": "Total ítems",
    "scanTotalAmount": "Total",
    "scanDone": "Listo — volver a caja",
    "scanUnknown": "Código {{code}} no encontrado",
    "scanCameraError": "No se pudo usar la cámara. Escriba el código o use el lector USB.",
    "sessionSalesCount": "Ventas de la sesión",
    "sessionSalesTotal": "Total vendido",
    "sessionClosed": "Caja cerrada",
    "sessionShow": "Mostrar valores de la sesión",
    "sessionHide": "Ocultar valores de la sesión",
    "catalogCacheStale": "Catálogo en caché. Actualizando en segundo plano.",
```

- [ ] **Step 4: Commit**

```bash
git add src/locales/langs/pt/common.json src/locales/langs/en/common.json src/locales/langs/es/common.json
git commit -m "$(cat <<'EOF'
feat(pos): add i18n for camera scan and session strip

EOF
)"
```

---

### Task 6: Session sales strip UI

**Files:**
- Create: `src/sections/pos/pos-session-sales-strip.tsx`

**Interfaces:**
- Consumes: `summarizeSessionSales` is used by parent; this component receives already computed numbers
- Produces: `PosSessionSalesStrip` props:

```ts
type Props = {
  cashChecked: boolean;
  cashOpen: boolean;
  loading: boolean;
  count: number;
  total: number;
};
```

- [ ] **Step 1: Create the strip component**

Create `src/sections/pos/pos-session-sales-strip.tsx`:

```tsx
import { useState } from 'react';

import Stack from '@mui/material/Stack';
import Skeleton from '@mui/material/Skeleton';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';

import { readSessionStripVisible, writeSessionStripVisible } from './pos-session-sales';

type Props = {
  cashChecked: boolean;
  cashOpen: boolean;
  loading: boolean;
  count: number;
  total: number;
};

export function PosSessionSalesStrip({ cashChecked, cashOpen, loading, count, total }: Props) {
  const { t } = useTranslate('common');
  const [visible, setVisible] = useState(() => readSessionStripVisible());

  const toggle = () => {
    setVisible((prev) => {
      const next = !prev;
      writeSessionStripVisible(next);
      return next;
    });
  };

  if (!cashChecked || loading) {
    return <Skeleton variant="rounded" height={56} sx={{ mb: 2 }} />;
  }

  return (
    <Stack
      direction="row"
      alignItems="center"
      spacing={1.5}
      sx={{
        mb: 2,
        px: 1.5,
        py: 1,
        borderRadius: 1.5,
        bgcolor: 'background.neutral',
      }}
    >
      <IconButton
        onClick={toggle}
        aria-label={visible ? t('pos.sessionHide') : t('pos.sessionShow')}
      >
        <Iconify icon={visible ? 'solar:eye-bold' : 'solar:eye-closed-bold'} />
      </IconButton>

      {!cashOpen ? (
        <Typography variant="subtitle2">{t('pos.sessionClosed')}</Typography>
      ) : (
        <Stack direction="row" spacing={3} sx={{ flex: 1 }}>
          <Stack>
            <Typography variant="caption" color="text.secondary">
              {t('pos.sessionSalesCount')}
            </Typography>
            <Typography variant="subtitle1">{visible ? count : '••••'}</Typography>
          </Stack>
          <Stack>
            <Typography variant="caption" color="text.secondary">
              {t('pos.sessionSalesTotal')}
            </Typography>
            <Typography variant="subtitle1" color="success.main">
              {visible ? fCurrency(total) : '••••'}
            </Typography>
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}
```

- [ ] **Step 2: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/pos/pos-session-sales-strip.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/pos-session-sales-strip.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 3: Commit**

```bash
git add src/sections/pos/pos-session-sales-strip.tsx
git commit -m "$(cat <<'EOF'
feat(pos): add hideable session sales strip

EOF
)"
```

---

### Task 7: Catalog keepMounted and press effect

**Files:**
- Modify: `src/sections/pos/product-list-dialog.tsx`

**Interfaces:**
- Consumes: existing `ProductListDialog` props
- Produces: `Dialog` `keepMounted`; tile `:active` press styles; images keep using `product.imageUrl` (browser HTTP cache + Cache API prefetch from checkout)

- [ ] **Step 1: Keep dialog mounted**

In `product-list-dialog.tsx`, change:

```tsx
<Dialog fullWidth maxWidth="lg" open={open} onClose={onClose}>
```

to:

```tsx
<Dialog fullWidth maxWidth="lg" open={open} onClose={onClose} keepMounted>
```

- [ ] **Step 2: Strengthen tile press styles**

Replace the existing `'&:active': { transform: 'scale(0.98)' }` block with:

```tsx
                      transition: (theme) =>
                        theme.transitions.create(
                          ['border-color', 'background-color', 'box-shadow', 'transform'],
                          { duration: 150 }
                        ),
                      '&:hover': {
                        bgcolor: (theme) =>
                          inCart
                            ? varAlpha(theme.vars.palette.primary.mainChannel, 0.16)
                            : 'action.hover',
                        borderColor: 'primary.main',
                      },
                      '&:active': {
                        transform: 'translateY(3px) scale(0.97)',
                        boxShadow: (theme) =>
                          `inset 0 3px 8px ${varAlpha(theme.vars.palette.grey['500Channel'], 0.32)}`,
                      },
```

Keep the existing non-active `transition` from being duplicated: remove the old `transition` that only listed border/background/box-shadow.

- [ ] **Step 3: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/pos/product-list-dialog.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/product-list-dialog.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 4: Commit**

```bash
git add src/sections/pos/product-list-dialog.tsx
git commit -m "$(cat <<'EOF'
feat(pos): keep catalog mounted and press tiles on tap

EOF
)"
```

---

### Task 8: Camera scan dialog

**Files:**
- Create: `src/sections/pos/pos-barcode-scan-dialog.tsx`
- Modify: `package.json` / `yarn.lock`

**Interfaces:**
- Consumes: cart rows from checkout (`key`, `productName`, `qty`, `unitPrice`, `imageUrl`); `playPosScanSuccess` is called by parent after a successful add; dialog calls `onCode(code: string, source: 'camera' | 'manual')`
- Produces:

```ts
export type PosScanCartRow = {
  key: string;
  productName: string;
  qty: number;
  unitPrice: number;
  imageUrl?: string;
};

type Props = {
  open: boolean;
  paused: boolean;
  rows: PosScanCartRow[];
  onClose: () => void;
  onCode: (code: string, source: 'camera' | 'manual') => void;
  onCameraIdle: () => void;
  onIncrease: (rowKey: string) => void;
  onDecrease: (rowKey: string) => void;
  onClear: () => void;
};
```

- [ ] **Step 1: Install ZXing**

Run: `yarn add @zxing/browser`

Expected: `package.json` lists `@zxing/browser`

- [ ] **Step 2: Create the dialog**

Create `src/sections/pos/pos-barcode-scan-dialog.tsx` with:

- MUI `Dialog` fullScreen on `xs`, `maxWidth="sm"` otherwise
- Title `t('pos.scanTitle')`, hint `t('pos.scanHint')`
- `<video>` ref, `playsInline`, `muted`, `autoPlay`
- Overlay corners + scan line using CSS
- Form: text field `autoFocus` + **Usar**; submit calls `onCode(value, 'manual')` so a USB wedge still works while the modal is open
- If `'BarcodeDetector' in window`, poll `detect(video)` every 250 ms with formats `ean_13`, `ean_8`, `upc_a`, `upc_e`, `code_128`, `code_39`
- Else `new BrowserMultiFormatReader().decodeFromVideoDevice(undefined, videoEl, callback)` and on result call `onCode(result.getText(), 'camera')`
- When `open` becomes false or component unmounts: stop detector interval, `controls.stop()`, stop tracks
- When `paused` is true, ignore camera callbacks (complements dialog open)
- Camera start failure: parent shows toast; dialog still shows manual field. Dialog itself calls `toast.error` via `t('pos.scanCameraError')` using `useTranslate` + `toast` from `src/components/snackbar`
- List rows with − / qty / +
- − on qty 1 still calls `onDecrease` (parent removes)
- Totals: sum of `qty` and sum of `qty * unitPrice`
- **Limpar tudo** opens `ConfirmDialog` with `t('pos.scanClearConfirm')`; confirm calls `onClear`
- **Pronto — voltar ao caixa** calls `onClose`
- Empty list copy: `t('pos.scanEmpty')`

Camera start sketch:

```tsx
useEffect(() => {
  if (!open) return undefined;
  let cancelled = false;
  let intervalId: number | null = null;
  let zxingControls: { stop: () => void } | null = null;
  const video = videoRef.current;

  async function start() {
    try {
      if ('BarcodeDetector' in window && video) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        await video.play().catch(() => {});
        const Detector = (
          window as unknown as {
            BarcodeDetector: new (opts?: { formats?: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
            };
          }
        ).BarcodeDetector;
        const detector = new Detector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'],
        });
        intervalId = window.setInterval(async () => {
          if (paused || !videoRef.current || videoRef.current.readyState < 2) return;
          const codes = await detector.detect(videoRef.current);
          const raw = codes[0]?.rawValue?.trim();
          if (raw) onCode(raw, 'camera');
          else onCameraIdle();
        }, 250);
        return;
      }

      const { BrowserMultiFormatReader } = await import('@zxing/browser');
      const reader = new BrowserMultiFormatReader();
      zxingControls = await reader.decodeFromVideoDevice(undefined, video ?? undefined, (result) => {
        if (paused) return;
        const text = result?.getText()?.trim();
        if (text) onCode(text, 'camera');
        else onCameraIdle();
      });
    } catch {
      toast.error(t('pos.scanCameraError'));
    }
  }

  start();

  return () => {
    cancelled = true;
    if (intervalId !== null) window.clearInterval(intervalId);
    zxingControls?.stop();
    const media = video?.srcObject as MediaStream | null;
    media?.getTracks().forEach((track) => track.stop());
    if (video) video.srcObject = null;
  };
}, [open, onCameraIdle, onCode, paused, t]);
```

Keep `onCode` stable in the parent with `useCallback`.

- [ ] **Step 3: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/pos/pos-barcode-scan-dialog.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/pos-barcode-scan-dialog.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 4: Amplify check**

Run: `yarn check:amplify`

Expected: PASS (Node 24 + install + build)

- [ ] **Step 5: Commit**

```bash
git add package.json yarn.lock src/sections/pos/pos-barcode-scan-dialog.tsx
git commit -m "$(cat <<'EOF'
feat(pos): add camera barcode scan dialog

EOF
)"
```

---

### Task 9: Wire checkout — cache, beep, scan, strip, complements

**Files:**
- Modify: `src/sections/pos/view/pos-checkout-view.tsx`

**Interfaces:**
- Consumes: Tasks 1–8 exports
- Produces: working POS on both routes

- [ ] **Step 1: Hydrate catalog from cache, then revalidate**

At start of `loadData`, after `if (!enterpriseId) return;`:

```ts
      const cached = await readPosCatalogCache(enterpriseId);
      if (cached?.length) {
        setProducts(cached.filter((p) => p.active));
      }
```

After `setProducts(prods.filter((p) => p.active));`:

```ts
      const active = prods.filter((p) => p.active);
      setProducts(active);
      await writePosCatalogCache(enterpriseId, active);
      prefetchPosCatalogImages(active.map((p) => p.imageUrl || '').filter(Boolean));
```

In `catch`, if products state is already non-empty from cache, `toast.warning(t('pos.catalogCacheStale'))` instead of replacing the error-only path. If products are empty, keep current error toast.

- [ ] **Step 2: Beep on add and unlock audio**

Import `playPosScanSuccess`, `playPosScanError`, `unlockPosScanAudio`.

On checkout mount:

```ts
  useEffect(() => {
    const unlock = () => unlockPosScanAudio();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);
```

At the end of `handleAddProduct`, after `setCart(...)`:

```ts
      playPosScanSuccess();
```

Also beep when modal + increases qty (`handleQtyChange` when next qty is higher). Do not beep on decrease.

- [ ] **Step 3: Load session sales for the strip**

Add state `sessionSales` and `sessionSalesLoading`. After cash session is known:

```ts
      try {
        setSessionSalesLoading(true);
        setSessionSales(await listSales(enterpriseId));
      } catch {
        setSessionSales([]);
      } finally {
        setSessionSalesLoading(false);
      }
```

Compute:

```ts
  const sessionSummary = useMemo(
    () => summarizeSessionSales(sessionSales, openCashSession),
    [openCashSession, sessionSales]
  );
```

Reload sales after successful `createSale` (`loadData` already runs on standalone; also call `listSales` again in both branches).

Render `<PosSessionSalesStrip ... />` immediately above the left-column cart `Card`.

- [ ] **Step 4: Scan button and dialog**

Add `scanModal = useBoolean()`.

Button beside Catálogo:

```tsx
                    <Button
                      variant="contained"
                      color="primary"
                      onClick={scanModal.onTrue}
                      startIcon={<Iconify icon="solar:camera-bold" />}
                      sx={{ flexShrink: 0 }}
                    >
                      {t('pos.scanButton')}
                    </Button>
```

Keep existing Catálogo button.

Handle code:

```ts
  const scanGateRef = useRef(createScanGate());

  const applyScannedCode = useCallback(
    (raw: string, source: 'camera' | 'manual') => {
      const code = normalizeBarcode(raw);
      if (!code) return;

      if (source === 'camera') {
        const verdict = shouldAcceptScan(scanGateRef.current, code, Date.now());
        scanGateRef.current = verdict.next;
        if (!verdict.accept) return;
      }

      const product = findProductByBarcode(products, code);
      if (!product) {
        playPosScanError();
        toast.error(t('pos.scanUnknown', { code }));
        return;
      }

      const existing = [...cart].reverse().find((row) => row.productId === product.id);
      const hasComplements = complementGroups.some(
        (group) => group.active && (group.productIds ?? []).includes(product.id)
      );

      if (hasComplements && existing) {
        handleAddProduct(product, {
          qty: 1,
          complements: existing.complements,
          notes: existing.notes,
        });
        return;
      }

      if (hasComplements) {
        setScanComplementProduct(product);
        return;
      }

      handleAddProduct(product);
    },
    [cart, complementGroups, handleAddProduct, products, t]
  );
```

Pass `onCameraIdle` from Task 8. Parent sets `scanGateRef.current = markScanAbsent(scanGateRef.current)` so the same code can add again after leaving the lens.

Mount:

```tsx
      <PosBarcodeScanDialog
        open={scanModal.value}
        paused={Boolean(scanComplementProduct)}
        rows={cart.map((row) => ({
          key: row.key,
          productName: row.productName,
          qty: row.qty,
          unitPrice: row.unitPrice,
          imageUrl: row.imageUrl,
        }))}
        onClose={scanModal.onFalse}
        onCode={applyScannedCode}
        onCameraIdle={() => {
          scanGateRef.current = markScanAbsent(scanGateRef.current);
        }}
        onIncrease={(rowKey) => {
          const row = cart.find((item) => item.key === rowKey);
          if (row) handleQtyChange(rowKey, row.qty + 1);
        }}
        onDecrease={(rowKey) => {
          const row = cart.find((item) => item.key === rowKey);
          if (!row) return;
          if (row.qty <= 1) handleRemoveCartRow(rowKey);
          else handleQtyChange(rowKey, row.qty - 1);
        }}
        onClear={() => {
          setCart([]);
          setDiscountAmount(0);
          setDiscountInput('');
          setAppliedLoyaltyCard(null);
        }}
      />
```

Mount `PosProductComplementsDialog` for `scanComplementProduct`. `onConfirm` calls `handleAddProduct` with complements and clears the scan complement product. `onClose` clears without adding.

`handleAddProduct` must keep `complements` and `notes` on `CartRow` (already present on the cart type in checkout). Confirm `CartRow` includes those fields before using `existing.complements`.

- [ ] **Step 5: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/pos/view/pos-checkout-view.tsx src/sections/pos/pos-barcode-scan-dialog.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/pos/view/pos-checkout-view.tsx src/sections/pos/pos-barcode-scan-dialog.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 6: Run unit tests**

Run:

```bash
yarn vitest run src/sections/pos/pos-barcode-lookup.test.ts src/sections/pos/pos-session-sales.test.ts src/sections/pos/pos-catalog-cache.test.ts
```

Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/sections/pos/view/pos-checkout-view.tsx src/sections/pos/pos-barcode-scan-dialog.tsx
git commit -m "$(cat <<'EOF'
feat(pos): wire camera scan, catalog cache, beep, and session strip

EOF
)"
```

---

### Task 10: Final verification

**Files:**
- None new

- [ ] **Step 1: Full unit suite for POS helpers**

Run: `yarn vitest run src/sections/pos/pos-barcode-lookup.test.ts src/sections/pos/pos-session-sales.test.ts src/sections/pos/pos-catalog-cache.test.ts src/sections/pos/pos-calculator.test.ts`

Expected: PASS

- [ ] **Step 2: Lint + tsc on all touched TS/TSX**

Run eslint `--max-warnings=0` on every created/modified `.ts`/`.tsx` from this plan, then `./node_modules/.bin/tsc --noEmit`.

Expected: 0 errors, 0 warnings

- [ ] **Step 3: Manual checklist on `/dashboard/pos` and `/pos/terminal`**

1. Escanear opens modal; known EAN adds to cart and list; success beep
2. Unknown code: error beep, toast, camera continues
3. USB wedge in the existing field still adds
4. Catalog reopen shows images without a blank flash; tile presses in
5. Strip starts hidden; eye shows count/total; reload keeps preference
6. Closed cash: strip shows closed, no totals
7. Clear all asks confirm and empties cart
8. Complement product: first scan opens dialog; second scan +1 with same options

- [ ] **Step 4: Amplify**

Run: `yarn check:amplify`

Expected: PASS
