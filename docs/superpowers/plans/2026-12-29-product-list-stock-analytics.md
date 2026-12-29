# Product List Stock Analytics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On `/dashboard/products/list`, the four strip cards show catalog count, merchandise cost value, stock volume by unit, and SKUs with stock.

**Architecture:** A pure helper reads products and batches and returns the four metrics. `ProductListView` loads `listProducts` and `listBatches` together and renders the helper output on the existing `ErpTableAnalytic` strip. Table tabs keep type and status filters. No new table column.

**Tech Stack:** React 18, MUI 5, Vitest, Firestore batches, i18n `common.json` pt/en/es.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-29-product-list-stock-analytics-design.md`
- Screen: product list only. Complements and categories tabs stay unchanged.
- Cards: exactly four `ErpTableAnalytic` cards.
- Catalog: product count from the loaded product list. Not filtered by the current table tab.
- Merchandise value: sum of `remainingQty * unitCost` for batches with `active === true` and `remainingQty > 0`. Cost basis, not sale price.
- Volume: sum `remainingQty` grouped by batch `unit`. Do not add different units into one number.
- Empty unit: treat blank `unit` as `un`.
- Unit order: `un`, `kg`, `L`, then any other units in locale-stable alphabetical order. Display example: `40 un · 120 L`.
- Quantity rounding: round each unit total and merchandise value to 2 decimal places.
- SKUs with stock: distinct batch `productId` whose summed remaining quantity across eligible batches is greater than 0. A remaining batch still counts even if that product is missing from the catalog list.
- Inactive products: catalog still counts them. Remaining stock still enters value, volume, and SKU count.
- Ineligible batches: inactive batches and batches with `remainingQty <= 0` are ignored.
- Product without batch: counts in catalog only.
- Type/status cards leave the strip. Table tabs keep type and status filters.
- Table columns unchanged. No new stock column.
- i18n in `src/locales/langs/{pt,en,es}/common.json`.
- Merchandise value uses `fCurrency`.
- Batch load failure: keep the product table, set batches to `[]`, toast, and render value/volume/SKU cards as zero.
- Before finishing any `.ts`/`.tsx`: `./node_modules/.bin/eslint --fix` + `./node_modules/.bin/eslint --max-warnings=0` on touched files + `./node_modules/.bin/tsc --noEmit`.
- Do not commit unless the user asks.

## File map

| File | Responsibility |
|------|----------------|
| `src/sections/inventory/product/product-stock-metrics.ts` | Compute catalog, cost value, volume by unit, SKUs with stock, and format volume |
| `src/sections/inventory/product/product-stock-metrics.test.ts` | Unit tests for the metrics helper |
| `src/locales/langs/{pt,en,es}/common.json` | Card titles, helper texts, batch load error |
| `src/sections/inventory/product/view/product-list-view.tsx` | Load batches, render the four cards |

---

### Task 1: Stock metrics helper (TDD)

**Files:**
- Create: `src/sections/inventory/product/product-stock-metrics.test.ts`
- Create: `src/sections/inventory/product/product-stock-metrics.ts`

**Interfaces:**
- Consumes: `Product` from `src/api/firestore/products.ts`, `Batch` from `src/api/firestore/batches.ts`
- Produces:
  - `export type StockVolumeByUnit = { unit: string; qty: number }`
  - `export type ProductStockMetrics = { catalogCount: number; merchandiseValue: number; volumeByUnit: StockVolumeByUnit[]; skusWithStock: number }`
  - `export function computeProductStockMetrics(products: Product[], batches: Batch[]): ProductStockMetrics`
  - `export function formatStockVolume(volumeByUnit: StockVolumeByUnit[]): string`

- [ ] **Step 1: Write the failing test**

Create `src/sections/inventory/product/product-stock-metrics.test.ts`:

```ts
import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';

import { it, expect, describe } from 'vitest';

import { formatStockVolume, computeProductStockMetrics } from './product-stock-metrics';

function makeProduct(overrides: Partial<Product> & Pick<Product, 'id'>): Product {
  return {
    name: overrides.id,
    sku: overrides.id,
    type: 'finished',
    unit: 'un',
    active: true,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    ...overrides,
  };
}

function makeBatch(overrides: Partial<Batch> & Pick<Batch, 'id' | 'productId'>): Batch {
  return {
    lotCode: overrides.id,
    productName: overrides.productId,
    productSku: overrides.productId,
    productType: 'finished',
    unit: 'un',
    initialQty: 10,
    remainingQty: 10,
    unitCost: 2,
    active: true,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    ...overrides,
  };
}

describe('computeProductStockMetrics', () => {
  it('sums remainingQty * unitCost and ignores inactive or zero-remaining batches', () => {
    const products = [makeProduct({ id: 'p1' })];
    const batches = [
      makeBatch({ id: 'b1', productId: 'p1', remainingQty: 4, unitCost: 2.5 }),
      makeBatch({ id: 'b2', productId: 'p1', remainingQty: 3, unitCost: 10, active: false }),
      makeBatch({ id: 'b3', productId: 'p1', remainingQty: 0, unitCost: 9 }),
    ];

    expect(computeProductStockMetrics(products, batches).merchandiseValue).toBe(10);
  });

  it('counts two batches of the same product as one SKU', () => {
    const products = [makeProduct({ id: 'p1' })];
    const batches = [
      makeBatch({ id: 'b1', productId: 'p1', remainingQty: 2 }),
      makeBatch({ id: 'b2', productId: 'p1', remainingQty: 5 }),
    ];

    expect(computeProductStockMetrics(products, batches).skusWithStock).toBe(1);
  });

  it('groups volume by unit and does not mix L with un', () => {
    const products = [makeProduct({ id: 'p1' }), makeProduct({ id: 'p2', unit: 'L' })];
    const batches = [
      makeBatch({ id: 'b1', productId: 'p1', remainingQty: 40, unit: 'un' }),
      makeBatch({ id: 'b2', productId: 'p2', remainingQty: 120, unit: 'L' }),
    ];

    expect(computeProductStockMetrics(products, batches).volumeByUnit).toEqual([
      { unit: 'un', qty: 40 },
      { unit: 'L', qty: 120 },
    ]);
  });

  it('treats a blank batch unit as un', () => {
    const products = [makeProduct({ id: 'p1' })];
    const batches = [makeBatch({ id: 'b1', productId: 'p1', remainingQty: 7, unit: '  ' })];

    expect(computeProductStockMetrics(products, batches).volumeByUnit).toEqual([
      { unit: 'un', qty: 7 },
    ]);
  });

  it('counts a product with no batch only in catalog', () => {
    const products = [makeProduct({ id: 'p1' }), makeProduct({ id: 'p2' })];
    const batches = [makeBatch({ id: 'b1', productId: 'p1', remainingQty: 4, unitCost: 3 })];
    const metrics = computeProductStockMetrics(products, batches);

    expect(metrics.catalogCount).toBe(2);
    expect(metrics.skusWithStock).toBe(1);
    expect(metrics.merchandiseValue).toBe(12);
  });

  it('keeps remaining stock of an inactive product in value, volume, and SKU count', () => {
    const products = [makeProduct({ id: 'p1', active: false })];
    const batches = [makeBatch({ id: 'b1', productId: 'p1', remainingQty: 6, unitCost: 1.5, unit: 'kg' })];
    const metrics = computeProductStockMetrics(products, batches);

    expect(metrics.catalogCount).toBe(1);
    expect(metrics.merchandiseValue).toBe(9);
    expect(metrics.volumeByUnit).toEqual([{ unit: 'kg', qty: 6 }]);
    expect(metrics.skusWithStock).toBe(1);
  });

  it('counts a remaining batch even when the product is missing from the catalog list', () => {
    const metrics = computeProductStockMetrics(
      [makeProduct({ id: 'p1' })],
      [makeBatch({ id: 'b1', productId: 'orphan', remainingQty: 2, unitCost: 4 })]
    );

    expect(metrics.catalogCount).toBe(1);
    expect(metrics.skusWithStock).toBe(1);
    expect(metrics.merchandiseValue).toBe(8);
  });
});

describe('formatStockVolume', () => {
  it('returns 0 when there is no stock volume', () => {
    expect(formatStockVolume([])).toBe('0');
  });

  it('joins unit totals in helper order', () => {
    expect(
      formatStockVolume([
        { unit: 'un', qty: 40 },
        { unit: 'L', qty: 120 },
      ])
    ).toBe('40 un · 120 L');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run src/sections/inventory/product/product-stock-metrics.test.ts`

Expected: FAIL because `./product-stock-metrics` does not exist.

- [ ] **Step 3: Write minimal implementation**

Create `src/sections/inventory/product/product-stock-metrics.ts`:

```ts
import type { Batch } from 'src/api/firestore/batches';
import type { Product } from 'src/api/firestore/products';

export type StockVolumeByUnit = {
  unit: string;
  qty: number;
};

export type ProductStockMetrics = {
  catalogCount: number;
  merchandiseValue: number;
  volumeByUnit: StockVolumeByUnit[];
  skusWithStock: number;
};

const UNIT_ORDER = ['un', 'kg', 'L'];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeUnit(unit: string): string {
  const trimmed = unit.trim();
  return trimmed || 'un';
}

function compareUnits(a: string, b: string): number {
  const aIndex = UNIT_ORDER.indexOf(a);
  const bIndex = UNIT_ORDER.indexOf(b);
  if (aIndex >= 0 && bIndex >= 0) return aIndex - bIndex;
  if (aIndex >= 0) return -1;
  if (bIndex >= 0) return 1;
  return a.localeCompare(b);
}

export function computeProductStockMetrics(
  products: Product[],
  batches: Batch[]
): ProductStockMetrics {
  const qtyByProduct = new Map<string, number>();
  const qtyByUnit = new Map<string, number>();
  let merchandiseValue = 0;

  batches.forEach((batch) => {
    if (!batch.active || batch.remainingQty <= 0) return;

    const qty = Number(batch.remainingQty) || 0;
    const unitCost = Number(batch.unitCost) || 0;
    merchandiseValue += qty * unitCost;

    qtyByProduct.set(batch.productId, (qtyByProduct.get(batch.productId) ?? 0) + qty);

    const unit = normalizeUnit(batch.unit);
    qtyByUnit.set(unit, (qtyByUnit.get(unit) ?? 0) + qty);
  });

  const volumeByUnit = Array.from(qtyByUnit.entries())
    .map(([unit, qty]) => ({ unit, qty: round2(qty) }))
    .sort((a, b) => compareUnits(a.unit, b.unit));

  const skusWithStock = Array.from(qtyByProduct.values()).filter((qty) => qty > 0).length;

  return {
    catalogCount: products.length,
    merchandiseValue: round2(merchandiseValue),
    volumeByUnit,
    skusWithStock,
  };
}

export function formatStockVolume(volumeByUnit: StockVolumeByUnit[]): string {
  if (!volumeByUnit.length) return '0';
  return volumeByUnit.map((item) => `${item.qty} ${item.unit}`).join(' · ');
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run src/sections/inventory/product/product-stock-metrics.test.ts`

Expected: PASS, 9 tests.

- [ ] **Step 5: Lint the helper files**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/inventory/product/product-stock-metrics.ts src/sections/inventory/product/product-stock-metrics.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/inventory/product/product-stock-metrics.ts src/sections/inventory/product/product-stock-metrics.test.ts
./node_modules/.bin/tsc --noEmit
```

Expected: zero errors and zero warnings.

---

### Task 2: i18n card labels

**Files:**
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Consumes: existing `products` object in each locale file
- Produces: `products.analytics.*` and `products.loadBatchesError`

- [ ] **Step 1: Add Portuguese keys**

In `src/locales/langs/pt/common.json`, inside `"products"`, after `"loadError"`, add:

```json
    "loadBatchesError": "Não foi possível carregar o estoque dos lotes",
```

After `"consultOpenFoodFacts"`, add:

```json
    "analytics": {
      "catalogTitle": "Catálogo",
      "catalogPrimary": "{{count}} itens",
      "catalogSecondary": "Cadastro de produtos",
      "valueTitle": "Valor de mercadoria",
      "valueSecondary": "Custo dos lotes em estoque",
      "volumeTitle": "Volume em estoque",
      "volumeSecondary": "Quantidade restante por unidade",
      "skusTitle": "SKUs com estoque",
      "skusPrimary": "{{count}} produtos",
      "skusSecondary": "Com saldo nos lotes"
    },
```

- [ ] **Step 2: Add English keys**

In `src/locales/langs/en/common.json`, inside `"products"`, after `"loadError"`, add:

```json
    "loadBatchesError": "Could not load batch stock",
```

After `"consultOpenFoodFacts"`, add:

```json
    "analytics": {
      "catalogTitle": "Catalog",
      "catalogPrimary": "{{count}} items",
      "catalogSecondary": "Product records",
      "valueTitle": "Merchandise value",
      "valueSecondary": "Cost of batches in stock",
      "volumeTitle": "Stock volume",
      "volumeSecondary": "Remaining quantity by unit",
      "skusTitle": "SKUs in stock",
      "skusPrimary": "{{count}} products",
      "skusSecondary": "With remaining batch quantity"
    },
```

- [ ] **Step 3: Add Spanish keys**

In `src/locales/langs/es/common.json`, inside `"products"`, after `"loadError"`, add:

```json
    "loadBatchesError": "No se pudo cargar el stock de los lotes",
```

After `"consultOpenFoodFacts"`, add:

```json
    "analytics": {
      "catalogTitle": "Catálogo",
      "catalogPrimary": "{{count}} ítems",
      "catalogSecondary": "Registro de productos",
      "valueTitle": "Valor de mercancía",
      "valueSecondary": "Costo de los lotes en stock",
      "volumeTitle": "Volumen en stock",
      "volumeSecondary": "Cantidad restante por unidad",
      "skusTitle": "SKUs con stock",
      "skusPrimary": "{{count}} productos",
      "skusSecondary": "Con saldo en los lotes"
    },
```

- [ ] **Step 4: Confirm JSON parses**

Run:

```bash
node -e "['pt','en','es'].forEach((lang) => { const data = require('./src/locales/langs/' + lang + '/common.json'); if (!data.products.analytics.catalogTitle || !data.products.loadBatchesError) throw new Error(lang); }); console.log('ok');"
```

Expected: `ok`

---

### Task 3: Wire the product list strip

**Files:**
- Modify: `src/sections/inventory/product/view/product-list-view.tsx`

**Interfaces:**
- Consumes:
  - `listBatches(enterpriseId: string): Promise<Batch[]>` from `src/api/firestore/batches.ts`
  - `computeProductStockMetrics(products, batches)` and `formatStockVolume(volumeByUnit)` from Task 1
  - `fCurrency` from `src/utils/format-number.ts`
  - i18n keys from Task 2
- Produces: four stock cards on the product list strip

- [ ] **Step 1: Add imports and batch state**

In `src/sections/inventory/product/view/product-list-view.tsx`:

Add type import:

```ts
import type { Batch } from 'src/api/firestore/batches';
```

Add value imports, keeping perfectionist order:

```ts
import { fCurrency } from 'src/utils/format-number';
import { listBatches } from 'src/api/firestore/batches';
```

Add after the `ProductImportDialog` import:

```ts
import { formatStockVolume, computeProductStockMetrics } from '../product-stock-metrics';
```

Add state next to `tableData`:

```ts
  const [batches, setBatches] = useState<Batch[]>([]);
```

- [ ] **Step 2: Load products and batches together**

Replace `loadProducts` with:

```ts
  const loadProducts = useCallback(async () => {
    if (!enterpriseId) {
      setTableData([]);
      setBatches([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [products, batchResult] = await Promise.all([
        listProducts(enterpriseId),
        listBatches(enterpriseId).then(
          (rows) => ({ ok: true as const, rows }),
          (error: unknown) => ({ ok: false as const, error })
        ),
      ]);
      setTableData(products);
      if (batchResult.ok) {
        setBatches(batchResult.rows);
      } else {
        console.error(batchResult.error);
        setBatches([]);
        toast.error(getFirebaseErrorMessage(batchResult.error, t('products.loadBatchesError')));
      }
    } catch (error) {
      console.error(error);
      toast.error(getFirebaseErrorMessage(error, t('products.loadError')));
      setTableData([]);
      setBatches([]);
    } finally {
      setLoading(false);
    }
  }, [enterpriseId, t]);
```

- [ ] **Step 3: Compute stock metrics**

Keep the existing tab `metrics` memo. Add after it:

```ts
  const stockMetrics = useMemo(
    () => computeProductStockMetrics(tableData, batches),
    [tableData, batches]
  );

  const stockCoveragePercent = stockMetrics.catalogCount
    ? Math.round((stockMetrics.skusWithStock / stockMetrics.catalogCount) * 100)
    : 0;
```

- [ ] **Step 4: Replace the four cards**

Replace the four `ErpTableAnalytic` blocks with:

```tsx
                <ErpTableAnalytic
                  title={t('products.analytics.catalogTitle')}
                  primaryValue={t('products.analytics.catalogPrimary', {
                    count: stockMetrics.catalogCount,
                  })}
                  secondaryValue={t('products.analytics.catalogSecondary')}
                  percent={100}
                  icon="solar:box-minimalistic-bold-duotone"
                  color={theme.vars.palette.primary.main}
                />

                <ErpTableAnalytic
                  title={t('products.analytics.valueTitle')}
                  primaryValue={fCurrency(stockMetrics.merchandiseValue)}
                  secondaryValue={t('products.analytics.valueSecondary')}
                  percent={stockMetrics.merchandiseValue > 0 ? 100 : 0}
                  icon="solar:wad-of-money-bold-duotone"
                  color={theme.vars.palette.warning.main}
                />

                <ErpTableAnalytic
                  title={t('products.analytics.volumeTitle')}
                  primaryValue={formatStockVolume(stockMetrics.volumeByUnit)}
                  secondaryValue={t('products.analytics.volumeSecondary')}
                  percent={stockCoveragePercent}
                  icon="solar:box-bold-duotone"
                  color={theme.vars.palette.info.main}
                />

                <ErpTableAnalytic
                  title={t('products.analytics.skusTitle')}
                  primaryValue={t('products.analytics.skusPrimary', {
                    count: stockMetrics.skusWithStock,
                  })}
                  secondaryValue={t('products.analytics.skusSecondary')}
                  percent={stockCoveragePercent}
                  icon="solar:checklist-minimalistic-bold-duotone"
                  color={theme.vars.palette.success.main}
                />
```

Do not change table tabs, filters, columns, complements, or categories.

- [ ] **Step 5: Lint the view**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/inventory/product/view/product-list-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/inventory/product/view/product-list-view.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: zero errors and zero warnings.

---

### Task 4: Final verification

**Files:**
- Test: `src/sections/inventory/product/product-stock-metrics.test.ts`
- Modify: none unless verification finds a defect in this slice

- [ ] **Step 1: Run helper tests and full Vitest**

Run:

```bash
yarn vitest run src/sections/inventory/product/product-stock-metrics.test.ts
yarn vitest run
```

Expected: helper tests PASS. Full suite PASS.

- [ ] **Step 2: Manual list check**

Open `http://localhost:8080/dashboard/products/list`.

1. Confirm the four cards are **Catálogo**, **Valor de mercadoria**, **Volume em estoque**, and **SKUs com estoque**.
2. Confirm the old cards **Insumos**, **Produtos Acabados**, and **Status Ativo** are gone from the strip.
3. Confirm tabs **Todos**, **Matéria-prima**, **Produto Acabado**, **Ativos**, and **Inativos** still filter the table.
4. Confirm the table still has no stock column.
5. Confirm volume uses separate units when both `un` and `L` exist, for example `40 un · 120 L`.
6. Do not create, edit, or deactivate a product during this check.

- [ ] **Step 3: Lint all slice TypeScript files**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/inventory/product/product-stock-metrics.ts src/sections/inventory/product/product-stock-metrics.test.ts src/sections/inventory/product/view/product-list-view.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/inventory/product/product-stock-metrics.ts src/sections/inventory/product/product-stock-metrics.test.ts src/sections/inventory/product/view/product-list-view.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: zero errors and zero warnings.
