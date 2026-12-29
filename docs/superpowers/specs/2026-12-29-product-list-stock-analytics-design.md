# Design: Indicadores de estoque na lista de produtos

**Date:** 2026-12-29
**Status:** Approved
**Route:** `/dashboard/products/list` (`ProductListView`)
**Approach:** Replace the four catalog/type/status cards with catalog count, merchandise cost value, stock volume by unit, and SKUs with stock

## 1. Context

The product list strip currently shows four cards: catalog count, raw-material count, finished-product count, and active/inactive status. Those cards repeat the same catalog totals. Type and status already exist as table tabs (`Todos`, `Matéria-prima`, `Produto Acabado`, `Ativos`, `Inativos`).

The user wants the strip to answer inventory questions: how many products exist, what the stocked merchandise is worth at cost, how much volume is in stock, and how many SKUs still have quantity.

Stock quantity lives on `enterprises/{enterpriseId}/batches`, not on the product document. Merchandise value uses batch `remainingQty * unitCost`.

## 2. Decisions (locked)

| Topic | Decision |
|--------|----------|
| Screen | Product list only. Complements and categories tabs stay unchanged. |
| Cards | Exactly four `ErpTableAnalytic` cards. |
| Catalog | Product count from the loaded product list. Not filtered by the current table tab. |
| Merchandise value | Sum of `remainingQty * unitCost` for batches with `active === true` and `remainingQty > 0`. Cost basis, not sale price. |
| Volume | Sum `remainingQty` grouped by batch `unit`. Do not add different units into one number. |
| Empty unit | Treat blank `unit` as `un`. |
| Unit order | `un`, `kg`, `L`, then any other units in locale-stable alphabetical order. Display example: `40 un · 120 L`. |
| Quantity rounding | Round each unit total and merchandise value to 2 decimal places. |
| SKUs with stock | Distinct batch `productId` whose summed remaining quantity across eligible batches is greater than 0. A remaining batch still counts even if that product is missing from the catalog list. |
| Inactive products | Catalog still counts them. If they still have remaining batch quantity, that stock still enters value, volume, and SKU count. |
| Ineligible batches | Inactive batches and batches with `remainingQty <= 0` are ignored. |
| Product without batch | Counts in catalog. Does not enter value, volume, or SKUs with stock. |
| Type/status cards | Removed from the strip. Table tabs keep type and status filters. |
| Table columns | Unchanged. No new stock column in this slice. |
| i18n | New card titles and helper texts in `pt`, `en`, and `es`. |
| Currency | Merchandise value uses `fCurrency`. |

## 3. Goals

1. On `/dashboard/products/list`, the four cards show catalog count, merchandise cost value, stock volume by unit, and SKUs with stock.
2. Value, volume, and SKU count come from active batches with remaining quantity.
3. Mixed units never collapse into a single volume number.
4. If batches fail to load, the product table still renders.

## 4. Non-goals

- Sale-price inventory valuation
- A new stock column on the product table
- Changing complements or categories panels
- Changing batch, POS, or dashboard inventory screens
- Filtering the four cards by the current table tab
- Showing low-stock or out-of-stock counts in this slice

## 5. Architecture

| Unit | Role |
|------|------|
| `computeProductStockMetrics` | Pure function in `src/sections/inventory/product/product-stock-metrics.ts`. Input: `Product[]` and `Batch[]`. Output: catalog count, merchandise value, volume-by-unit list, SKU-with-stock count. |
| `formatStockVolume` | Pure helper in the same file. Turns the volume-by-unit list into the card primary string. Empty stock returns `0`. |
| `ProductListView` | Loads `listProducts` and `listBatches` together. Renders the four cards from the helper output. |
| Locales | Keys under `products.analytics.*` in `src/locales/langs/{pt,en,es}/common.json`. |

Data flow:

1. `ProductListView` loads products and batches for the current `enterpriseId`.
2. Catalog metrics that still drive table tabs (`rawCount`, `finishedCount`, `activeCount`, `inactiveCount`) stay computed from products.
3. Strip cards use `computeProductStockMetrics(products, batches)`.

## 6. Card copy

Portuguese labels, with matching `en` and `es` keys:

| Card | Title | Primary | Secondary |
|------|--------|---------|-----------|
| Catalog | Catálogo | `{n} itens` | Cadastro de produtos |
| Merchandise value | Valor de mercadoria | formatted currency | Custo dos lotes em estoque |
| Volume | Volume em estoque | `40 un · 120 L` or `0` | Quantidade restante por unidade |
| SKUs with stock | SKUs com estoque | `{n} produtos` | Com saldo nos lotes |

Percents on `ErpTableAnalytic`:

- Catalog: `100`
- Merchandise value: `100` when value is greater than 0, otherwise `0`
- Volume: SKUs with stock divided by catalog count, `0` when catalog is empty
- SKUs with stock: same ratio as volume

## 7. Load and error handling

- Load products and batches in parallel.
- Product load failure keeps the current behavior: empty table and error toast.
- Batch load failure: keep the product table, set batches to `[]`, show a toast, and render value/volume/SKU cards as zero.
- Missing `enterpriseId` keeps the current empty-enterprise state.

## 8. Testing

Vitest on `computeProductStockMetrics` and `formatStockVolume`:

- Cost value sums `remainingQty * unitCost` and ignores inactive or zero-remaining batches
- Two batches of the same product count as one SKU
- Volume groups by unit and does not mix `L` with `un`
- Blank unit becomes `un`
- Product with no batch counts only in catalog
- Inactive product with remaining stock still enters value, volume, and SKU count

Manual check on `/dashboard/products/list`: four new cards, table tabs still filter type/status, no new table column.

## 9. Files

- Create: `src/sections/inventory/product/product-stock-metrics.ts`
- Create: `src/sections/inventory/product/product-stock-metrics.test.ts`
- Modify: `src/sections/inventory/product/view/product-list-view.tsx`
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`
