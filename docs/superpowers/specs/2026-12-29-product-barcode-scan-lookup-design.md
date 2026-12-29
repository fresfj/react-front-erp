# Design: Scanner de código de barras no cadastro de produto

**Date:** 2026-12-29
**Status:** Approved
**Routes:** `/dashboard/products/create` and `/dashboard/products/:id/edit` (`ProductForm`)
**Approach:** Shared camera core + slim product scan dialog; lookup Open Food Facts after a successful read

## 1. Context

`ProductForm` already has **Buscar pelo código** beside the EAN field. That button looks up Open Food Facts from the typed EAN. It does not open the camera.

POS already scans barcodes with `BarcodeDetector` or `@zxing/browser`. That camera path lives inside `PosBarcodeScanDialog`, which also shows the cart.

The user wants the same scan pattern on the product form, at the top and beside EAN. After a read, fill EAN and run the existing Open Food Facts lookup. If category cannot be matched, select **Outros**.

## 2. Decisions (locked)

| Topic | Decision |
|--------|----------|
| Screens | Create and edit. Same `ProductForm`. |
| Buttons | **Buscar pelo código** at the top of the form **and** beside the EAN field. Both open the same scan dialog. |
| Click action | Open the scanner. Do not look up the typed EAN until a code is read or entered in the dialog. |
| After read | Close the dialog, write the normalized EAN, run Open Food Facts lookup immediately. |
| Fill rule | Keep the current empty-only fill for name, SKU, description, and image. Never overwrite a value already typed or uploaded. |
| Category on create | If lookup succeeds and the category is still the form default (`Açaí Processado`) or empty, set **Outros** when no matching category exists. This slice does not map Open Food Facts categories, so a successful lookup on an unchanged create form selects **Outros**. If the user already changed category, keep that choice. |
| Category on edit | Keep the saved product category. Do not overwrite it. If the saved category is empty, apply the same **Outros** fallback. |
| Category match | Case-insensitive match against the form category options. Fallback label is the option named `Outros` or `Outro`. |
| Save | Lookup never saves the product. The user reviews and clicks save. |
| POS | POS scan dialog keeps cart, +/−, and clear. Only the camera start/stop/detect path is shared. |
| Camera | Same rules as POS: HTTPS or localhost; rear camera preferred; `BarcodeDetector` when present, else `@zxing/browser`. |

## 3. Goals

1. On create or edit, **Buscar pelo código** at the top or beside EAN opens the scan dialog.
2. A successful read fills EAN and looks up Open Food Facts, filling empty name/SKU/description/image.
3. On create, an unmatched category becomes **Outros** when the user has not chosen another category.
4. Camera, lookup, and category fallback stay usable if the camera fails: the dialog still accepts a typed or USB code.

## 4. Non-goals

- Cart, beep, or POS checkout behavior on the product form
- Auto-lookup while typing in the EAN field
- Mapping Open Food Facts categories, NCM, price, or stock
- Changing POS cart scan flow beyond extracting the shared camera helper
- Saving the product from the scan dialog

## 5. Architecture

| Unit | Role |
|------|------|
| Shared camera helper | Start stream, detect codes, stop tracks. Used by POS and the product scan dialog. Built from the current POS camera effect and `pos-camera-access.ts`. |
| `ProductBarcodeScanDialog` | Slim dialog: camera preview, manual field, **Usar**, close. No cart. Calls `onCode` once per accepted read. |
| Category fallback helper | Pure function: given current category, option list, and whether the category is still the create default, return the next category or leave it unchanged. |
| `ProductForm` | Top button + EAN button open the dialog. On code: set EAN, lookup, apply empty patch, apply category fallback. |
| Existing `src/api/open-food-facts.ts` | Normalize, validate, fetch, empty-field patch. Unchanged lookup contract. |

i18n: reuse `products.lookupBarcode*` and add scan dialog strings in `src/locales/langs/{pt,en,es}/common.json`. Camera error toasts may reuse `pos.scanCamera*` or product-scoped copies with the same meaning.

## 6. UI

Top of `ProductForm`, above the details card:

- Outlined button **Buscar pelo código**, same label as the EAN button.
- Loading state while the Open Food Facts request runs.

EAN row keeps the field and the second **Buscar pelo código** button.

Scan dialog:

- Title for product registration, not POS cart.
- Camera preview with the same scan affordance as POS.
- Field **Digite ou leia o código** + **Usar**.
- Close (X / backdrop) stops the camera and does not look up.
- No item list, totals, or **Pronto**.

On phone the dialog may use the same bottom-sheet sizing as POS. Desktop stays a centered dialog.

## 7. Data flow

1. User clicks either **Buscar pelo código**.
2. Dialog opens and requests the camera on that user gesture.
3. Code arrives from camera, **Usar**, or USB Enter in the manual field.
4. Normalize digits. If the code is not 8/12/13/14 digits, toast invalid barcode, keep the dialog open, do not fetch.
5. Valid code: close dialog, stop camera, `setValue('ean', code)`.
6. Lookup Open Food Facts with the existing helper.
7. Apply the empty-field patch for name, SKU, description, image.
8. Apply category fallback per section 2.
9. Toast success. User edits and saves as today.

With the dialog closed, a USB reader can still type into the EAN field. That typed EAN is not looked up until the user opens the scanner and confirms a code, or types the code in the dialog manual field.

## 8. Error handling

| Case | Behavior |
|------|----------|
| Camera denied, missing, or insecure context | Toast. Manual field stays visible. |
| Invalid barcode | Toast. No request. Dialog stays open. |
| Product not in Open Food Facts | Toast not found. EAN stays filled. Other fields and category unchanged. |
| Network or HTTP error | Toast lookup failed. EAN stays filled. Other fields and category unchanged. |
| Lookup success, create, category still default | Set **Outros**. |
| Lookup success, edit, category already saved | Keep saved category. |
| Lookup success, user already changed category on create | Keep the chosen category. |

No retry loop.

## 9. Testing

Unit:

- Category helper: create default + successful lookup → **Outros**.
- Category helper: user-chosen category stays.
- Category helper: edit with saved category stays.
- Category helper: empty category → **Outros**.
- Existing Open Food Facts tests remain green.

Manual, create and edit:

1. Top button and EAN button both open the scanner.
2. Read or type `7891000248768`. Dialog closes. KitKat fills empty fields.
3. Create: category becomes **Outros** if it was still the default.
4. Edit Coca-Cola (or another product with a saved category): category does not change.
5. Invalid `123` in the dialog: toast, dialog stays open.
6. Camera on Mac `localhost`. Phone camera still needs HTTPS.

## 10. Files

| File | Role |
|------|------|
| Shared camera module extracted from POS | Start/detect/stop camera |
| `src/sections/pos/pos-barcode-scan-dialog.tsx` | Use shared camera; keep cart UI |
| New product scan dialog | Slim scan UI for `ProductForm` |
| Category fallback helper + test | **Outros** rule |
| `src/sections/inventory/product/product-form.tsx` | Top button, open dialog, lookup, category |
| `src/locales/langs/{pt,en,es}/common.json` | Scan dialog strings |
