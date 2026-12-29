# Design: Botões de consulta externa do EAN no cadastro de produto

**Date:** 2026-12-29
**Status:** Approved
**Routes:** `/dashboard/products/create` and `/dashboard/products/:id/edit` (`ProductForm`)
**Example:** `/dashboard/products/dS8nt6pggMVVdzb9nuru/edit` with EAN `7894900700015`
**Approach:** Two always-visible outlined buttons on the EAN row, disabled until the EAN is a lookup barcode; each opens an external page in a new tab

## 1. Context

`ProductForm` already has **Buscar pelo código** beside the EAN field. That flow scans or types a code and looks up Open Food Facts to fill empty form fields. It does not open an external page for a person to inspect the code or the public product sheet.

The user wants two consult actions on the **Propriedades** card, after the EAN is filled:

- Validate the code on EAN Check, which also shows the generated barcode:
  `https://eancheck.com/barcode-identifier?q=7894900700015`
- Open the public Open Food Facts product page:
  `https://world.openfoodfacts.org/product/7894900700015`

These actions are for human review. They do not replace the existing lookup, do not write extra fields, and do not save the product.

## 2. Decisions (locked)

| Topic | Decision |
|--------|----------|
| Screens | Create and edit. Same `ProductForm`. |
| Buttons | Two labeled outlined buttons: **Validar no EAN Check** and **Ver no Open Food Facts**. |
| Placement | EAN field on its own line. The three buttons (**Buscar pelo código**, **Validar no EAN Check**, **Ver no Open Food Facts**) sit on the next line and wrap when the row does not fit. |
| Visibility | Both buttons stay visible at all times. |
| Enablement | Disabled until `isLookupBarcode(normalizeProductBarcode(ean))` is true (8, 12, 13, or 14 digits after stripping non-digits). |
| Click | Open the matching URL in a new tab with `rel="noopener noreferrer"`. Stay on the product form. |
| Code in the URL | Use the normalized digits, not the raw typed string. |
| Check digit | Do not validate the check digit in the ERP. EAN Check is the validator. Length-only gate matches the existing lookup helper. |
| Lookup | **Buscar pelo código** is unchanged. |
| Save | Consult never saves, never patches name/SKU/description/image/category, and never writes Firestore. |
| Local barcode | Do not render a barcode image in the ERP. EAN Check shows the barcode. |

## 3. Goals

1. On create or edit, with a valid EAN in the field, **Validar no EAN Check** opens `https://eancheck.com/barcode-identifier?q=<digits>` in a new tab.
2. **Ver no Open Food Facts** opens `https://world.openfoodfacts.org/product/<digits>` in a new tab.
3. Buttons are disabled when the EAN is empty or not 8/12/13/14 digits.
4. Existing scan and lookup keep working.

## 4. Non-goals

- A single **Consultar** menu
- Hiding the buttons until the EAN is valid
- Check-digit validation inside the ERP
- Embedding EAN Check or Open Food Facts in an iframe
- Fetching those pages from the ERP
- Generating or printing a barcode image in the ERP
- Changing POS scan or POS checkout
- Auto-opening a tab after lookup or scan

## 5. Architecture

| Unit | Role |
|------|------|
| URL helpers | Pure functions `buildEanCheckIdentifierUrl(raw)` and `buildOpenFoodFactsProductUrl(raw)` in `src/api/ean-consult-urls.ts`. Each returns an absolute URL or `null`. Both call `normalizeProductBarcode` and `isLookupBarcode` from `src/api/open-food-facts.ts`. |
| `ProductForm` | Watch `ean`. Render the two buttons on the Propriedades EAN row. Click opens the URL in a new tab. |
| Locales | New keys under `products` in `src/locales/langs/{pt,en,es}/common.json`. |

No Cloud Function, Firestore, or Storage change.

## 6. UI

On the **Propriedades** card:

1. EAN field, spanning the full Propriedades grid width on desktop so the field is not squeezed beside SKU
2. On the line below, left to right, wrapping when needed: **Buscar pelo código**, **Validar no EAN Check**, **Ver no Open Food Facts**

Consult buttons:

- `variant="outlined"`
- Default button size
- `disabled` when the current EAN is not a lookup barcode
- Enabled state does not depend on lookup success: a valid typed EAN is enough, including on edit of a saved product

Labels:

| Locale | EAN Check | Open Food Facts |
|--------|-----------|-----------------|
| pt | Validar no EAN Check | Ver no Open Food Facts |
| en | Validate on EAN Check | View on Open Food Facts |
| es | Validar en EAN Check | Ver en Open Food Facts |

## 7. Data flow

1. User types, scans, or loads an EAN.
2. Form watches `ean`, normalizes digits, and enables the consult buttons only when `isLookupBarcode` is true.
3. User clicks **Validar no EAN Check**.
4. Helper builds `https://eancheck.com/barcode-identifier?q=${digits}`.
5. `window.open(url, '_blank', 'noopener,noreferrer')`.
6. User clicks **Ver no Open Food Facts**.
7. Helper builds `https://world.openfoodfacts.org/product/${digits}`.
8. Same `window.open` call.
9. If the helper returns `null` (button should already be disabled), do nothing.

Example for product `dS8nt6pggMVVdzb9nuru` if the field holds `7894900700015`:

- EAN Check: `https://eancheck.com/barcode-identifier?q=7894900700015`
- Open Food Facts: `https://world.openfoodfacts.org/product/7894900700015`

If the user types `789.4900 700015`, normalize to `7894900700015` before enabling and before building the URL.

## 8. Error handling

| Case | Behavior |
|------|----------|
| Empty or short EAN | Buttons disabled. No toast. |
| Popup blocked | Browser default. No ERP toast required in this slice. |
| External site down | The new tab shows the site error. ERP stays on the form. |
| Lookup failure | Consult buttons stay enabled if the EAN is still a valid length. |

## 9. Testing

- Unit tests for the URL helpers: valid 8/12/13/14 digit codes produce both URLs; punctuation is stripped; invalid lengths return `null`.
- Existing `isLookupBarcode` tests remain the length source of truth.
- Manual: edit `http://localhost:8080/dashboard/products/dS8nt6pggMVVdzb9nuru/edit`, confirm both buttons, open both tabs with the product EAN, confirm create form enables the buttons after a valid EAN is entered, confirm they stay disabled for an incomplete code.

ESLint `--fix` + `--max-warnings=0` on changed `.ts`/`.tsx` and `tsc --noEmit` before finish.

## 10. Out of scope for commit

Do not include unrelated dirty files (recipe card padding, yarn.lock unless the slice needs it, previous barcode slice) in this consult slice. Commit only when the user asks.
