# Design: Cadastro de produto por código de barras (Open Food Facts)

**Date:** 2026-12-29
**Status:** Approved
**Routes:** `/dashboard/products/create` and `/dashboard/products/:id/edit` (`ProductForm`)
**Approach:** Lookup helper + button on the existing EAN field

## 1. Context

Product create and edit share `ProductForm`. The properties card already has **Código de Barras (EAN-13 / GTIN)**. Saving stores `ean` on the Firestore product. Nothing looks that code up in an external catalog.

Open Food Facts is free, needs no API key, and allows browser calls (`Access-Control-Allow-Origin: *`). A live check of EAN `7891000248768` returned KitKat, brand Nestlé, and a front image. The API does not provide a reliable NCM.

The user chose Open Food Facts and confirmed lookup only when they click a button.

## 2. Decisions (locked)

| Topic | Decision |
|--------|----------|
| Source | Open Food Facts only. No Cosmos, SI5, or paid catalog in this slice. |
| Trigger | Button **Buscar pelo código** beside the EAN field. No auto-lookup on digit count. No camera in this slice. |
| Screens | Same `ProductForm` on create and edit. The products list does not call the API. |
| Fill rule | Write a field only when it is empty (trimmed). Never overwrite a value the user already typed or uploaded. |
| Name | `product_name_pt`, else `product_name`. |
| SKU | If SKU is empty, copy the normalized EAN. |
| Description | If empty, join brand and quantity with ` · ` when those values exist. |
| Image | If `imageUrl` is empty, set the Open Food Facts `image_front_url` string. Existing save already keeps a string URL. |
| Untouched | Price, NCM, CEST, stock, type, category, unit, supplier, fiscal fields. |
| Review | Lookup never saves the product. The user reviews and clicks save. |
| Errors | Invalid/short code, product not found, network/API failure. Toast in the active language. Form stays usable. |

## 3. Goals

1. On create or edit, the user enters a barcode, clicks **Buscar pelo código**, and empty name/SKU/description/image fill from Open Food Facts.
2. A missing product or API error shows a toast and leaves the form as it was.
3. Lookup logic is a typed helper with unit tests, independent of the form UI.

## 4. Non-goals

- Camera scan on the product form
- Auto-lookup while typing
- NCM, price, or stock from any catalog
- Cosmos or other paid APIs
- Bulk import by barcode
- Changing POS scan, catalog cache, or session strip

## 5. Architecture

Isolated unit:

- Create `src/api/open-food-facts.ts`
  - `normalizeProductBarcode(raw: string): string` — keep digits only
  - `isLookupBarcode(code: string): boolean` — true for 8, 12, 13, or 14 digits
  - `lookupOpenFoodFactsProduct(ean: string): Promise<OpenFoodFactsProduct | null>`
- `OpenFoodFactsProduct`: `{ ean, name, brands?, quantity?, imageUrl? }`
- `ProductForm` calls the helper from the button, then `setValue` only on empty fields
- i18n keys under `products.*` in `src/locales/langs/{pt,en,es}/common.json`

Request:

`GET https://world.openfoodfacts.org/api/v2/product/{ean}.json?fields=code,product_name,product_name_pt,brands,quantity,image_front_url`

`status !== 1` or missing product → `null` (not found). HTTP or network failure throws; the form catches and toasts.

Do not send secrets. Browser `fetch` cannot set `User-Agent`; that is acceptable for this slice.

## 6. Data flow

1. User types or pastes the barcode in the EAN field.
2. User clicks **Buscar pelo código**.
3. Normalize digits. If the code is not 8/12/13/14 digits, toast invalid barcode and stop.
4. Button shows loading. Call Open Food Facts.
5. If `null`, toast not found. Stop.
6. If found, fill empty name, empty SKU, empty description, empty image. Leave filled fields unchanged.
7. Toast success. User edits if needed and saves as today.

Edit screen uses the same button. Existing name/SKU/image stay if already filled.

## 7. Error handling

| Case | Behavior |
|------|----------|
| Empty or invalid barcode | Toast invalid code. No request. |
| Product not in Open Food Facts | Toast not found. Form unchanged. |
| Network or HTTP error | Toast lookup failed. Form unchanged. |
| Product found but name empty | Fill other empty fields that have values. If name stays empty, user still types it before save (schema requires name). |

No retry loop.

## 8. Testing

Unit tests in `src/api/open-food-facts.test.ts`:

- Normalize strips spaces and punctuation
- Accept 8, 12, 13, 14 digits; reject shorter/longer
- Map `product_name_pt` over `product_name`
- `status: 0` returns `null`
- Description helper joins brand and quantity, omits blanks

Mock `fetch`. Do not hit the live API in unit tests.

Manual: create product, lookup `7891000248768`, confirm KitKat name and image, save. Repeat with name already filled and confirm it is not overwritten.

## 9. i18n

Add keys (wording may vary by language, meaning stays):

- `products.lookupBarcode` — Buscar pelo código
- `products.lookupBarcodeInvalid` — Código de barras inválido
- `products.lookupBarcodeNotFound` — Produto não encontrado no Open Food Facts
- `products.lookupBarcodeError` — Não foi possível consultar o código de barras
- `products.lookupBarcodeSuccess` — Dados preenchidos a partir do código de barras. Revise antes de salvar.

## 10. Files

| File | Role |
|------|------|
| `src/api/open-food-facts.ts` | Normalize, validate, fetch, map |
| `src/api/open-food-facts.test.ts` | Unit tests |
| `src/sections/inventory/product/product-form.tsx` | Button + fill empty fields |
| `src/locales/langs/{pt,en,es}/common.json` | Strings |
