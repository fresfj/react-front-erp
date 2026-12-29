# Product EAN Consult Buttons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On product create and edit, the Propriedades EAN row shows **Validar no EAN Check** and **Ver no Open Food Facts**. With a valid EAN, each button opens the matching external page in a new tab.

**Architecture:** Pure URL helpers normalize the EAN and return absolute URLs or `null`. `ProductForm` watches `ean`, enables the buttons only for 8/12/13/14 digits, and opens the URL with `window.open`. Existing scan and Open Food Facts lookup stay unchanged.

**Tech Stack:** React 18, MUI 5, React Hook Form, Vitest, i18n `common.json` pt/en/es.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-29-product-ean-consult-buttons-design.md`
- Screens: create and edit. Same `ProductForm`.
- Buttons: two labeled outlined buttons, always visible: **Validar no EAN Check** and **Ver no Open Food Facts**.
- Placement: same EAN row, after **Buscar pelo código**. Wrap when the row does not fit.
- Enablement: disabled until `isLookupBarcode(normalizeProductBarcode(ean))` is true (8, 12, 13, or 14 digits).
- Click: `window.open(url, '_blank', 'noopener,noreferrer')`. Stay on the product form.
- URL digits: normalized digits only, never the raw typed string.
- Do not validate the check digit in the ERP.
- Consult never saves, never patches form fields except reading `ean`, and never writes Firestore.
- Do not render a barcode image in the ERP.
- **Buscar pelo código** and scan dialog stay unchanged.
- i18n in `src/locales/langs/{pt,en,es}/common.json`.
- Before finishing any `.ts`/`.tsx`: `./node_modules/.bin/eslint --fix` + `./node_modules/.bin/eslint --max-warnings=0` on touched files + `./node_modules/.bin/tsc --noEmit`.
- Do not commit unless the user asks.
- Do not include unrelated dirty files (`product-recipe-section.tsx`, previous barcode slice, `yarn.lock`).

## File map

| File | Responsibility |
|------|----------------|
| `src/api/ean-consult-urls.ts` | Build EAN Check and Open Food Facts consult URLs |
| `src/api/ean-consult-urls.test.ts` | Unit tests for both URL helpers |
| `src/locales/langs/{pt,en,es}/common.json` | Button labels |
| `src/sections/inventory/product/product-form.tsx` | Watch EAN, render buttons, open tabs |

---

### Task 1: Consult URL helpers (TDD)

**Files:**
- Create: `src/api/ean-consult-urls.test.ts`
- Create: `src/api/ean-consult-urls.ts`

**Interfaces:**
- Consumes: `normalizeProductBarcode(raw: string): string` and `isLookupBarcode(code: string): boolean` from `src/api/open-food-facts.ts`
- Produces:
  - `buildEanCheckIdentifierUrl(raw: string): string | null`
  - `buildOpenFoodFactsProductUrl(raw: string): string | null`

- [ ] **Step 1: Write the failing test**

Create `src/api/ean-consult-urls.test.ts`:

```ts
import { it, expect, describe } from 'vitest';

import { buildEanCheckIdentifierUrl, buildOpenFoodFactsProductUrl } from './ean-consult-urls';

describe('buildEanCheckIdentifierUrl', () => {
  it('builds the identifier URL for 8, 12, 13 and 14 digits', () => {
    expect(buildEanCheckIdentifierUrl('12345678')).toBe(
      'https://eancheck.com/barcode-identifier?q=12345678'
    );
    expect(buildEanCheckIdentifierUrl('123456789012')).toBe(
      'https://eancheck.com/barcode-identifier?q=123456789012'
    );
    expect(buildEanCheckIdentifierUrl('7894900700015')).toBe(
      'https://eancheck.com/barcode-identifier?q=7894900700015'
    );
    expect(buildEanCheckIdentifierUrl('17891000248768')).toBe(
      'https://eancheck.com/barcode-identifier?q=17891000248768'
    );
  });

  it('strips punctuation before building the URL', () => {
    expect(buildEanCheckIdentifierUrl('789.4900 700015')).toBe(
      'https://eancheck.com/barcode-identifier?q=7894900700015'
    );
  });

  it('returns null for invalid lengths', () => {
    expect(buildEanCheckIdentifierUrl('1234567')).toBeNull();
    expect(buildEanCheckIdentifierUrl('123456789012345')).toBeNull();
    expect(buildEanCheckIdentifierUrl('')).toBeNull();
    expect(buildEanCheckIdentifierUrl('abc')).toBeNull();
  });
});

describe('buildOpenFoodFactsProductUrl', () => {
  it('builds the product page URL for 8, 12, 13 and 14 digits', () => {
    expect(buildOpenFoodFactsProductUrl('12345678')).toBe(
      'https://world.openfoodfacts.org/product/12345678'
    );
    expect(buildOpenFoodFactsProductUrl('123456789012')).toBe(
      'https://world.openfoodfacts.org/product/123456789012'
    );
    expect(buildOpenFoodFactsProductUrl('7894900700015')).toBe(
      'https://world.openfoodfacts.org/product/7894900700015'
    );
    expect(buildOpenFoodFactsProductUrl('17891000248768')).toBe(
      'https://world.openfoodfacts.org/product/17891000248768'
    );
  });

  it('strips punctuation before building the URL', () => {
    expect(buildOpenFoodFactsProductUrl('789.4900 700015')).toBe(
      'https://world.openfoodfacts.org/product/7894900700015'
    );
  });

  it('returns null for invalid lengths', () => {
    expect(buildOpenFoodFactsProductUrl('1234567')).toBeNull();
    expect(buildOpenFoodFactsProductUrl('123456789012345')).toBeNull();
    expect(buildOpenFoodFactsProductUrl('')).toBeNull();
    expect(buildOpenFoodFactsProductUrl('abc')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
./node_modules/.bin/vitest run src/api/ean-consult-urls.test.ts
```

Expected: FAIL because `./ean-consult-urls` does not exist.

- [ ] **Step 3: Write minimal implementation**

Create `src/api/ean-consult-urls.ts`:

```ts
import { isLookupBarcode, normalizeProductBarcode } from './open-food-facts';

const EAN_CHECK_IDENTIFIER_URL = 'https://eancheck.com/barcode-identifier';
const OFF_PRODUCT_PAGE_URL = 'https://world.openfoodfacts.org/product';

function consultDigits(raw: string): string | null {
  const digits = normalizeProductBarcode(raw);
  return isLookupBarcode(digits) ? digits : null;
}

export function buildEanCheckIdentifierUrl(raw: string): string | null {
  const digits = consultDigits(raw);
  if (!digits) return null;
  return `${EAN_CHECK_IDENTIFIER_URL}?q=${digits}`;
}

export function buildOpenFoodFactsProductUrl(raw: string): string | null {
  const digits = consultDigits(raw);
  if (!digits) return null;
  return `${OFF_PRODUCT_PAGE_URL}/${digits}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:

```bash
./node_modules/.bin/vitest run src/api/ean-consult-urls.test.ts
./node_modules/.bin/eslint --fix src/api/ean-consult-urls.ts src/api/ean-consult-urls.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/api/ean-consult-urls.ts src/api/ean-consult-urls.test.ts
./node_modules/.bin/tsc --noEmit
```

Expected: tests PASS; eslint zero warnings; `tsc --noEmit` zero errors.

- [ ] **Step 5: Commit**

Skip. Do not commit unless the user asks.

---

### Task 2: i18n button labels

**Files:**
- Modify: `src/locales/langs/pt/common.json` (`products.scanUse` block)
- Modify: `src/locales/langs/en/common.json` (`products.scanUse` block)
- Modify: `src/locales/langs/es/common.json` (`products.scanUse` block)

**Interfaces:**
- Consumes: existing `products.scanUse` keys
- Produces: `products.consultEanCheck` and `products.consultOpenFoodFacts` in pt, en, es

- [ ] **Step 1: Add Portuguese keys**

In `src/locales/langs/pt/common.json`, after `"scanUse": "Usar",` inside `products`, insert:

```json
    "consultEanCheck": "Validar no EAN Check",
    "consultOpenFoodFacts": "Ver no Open Food Facts",
```

- [ ] **Step 2: Add English keys**

In `src/locales/langs/en/common.json`, after `"scanUse": "Use",` inside `products`, insert:

```json
    "consultEanCheck": "Validate on EAN Check",
    "consultOpenFoodFacts": "View on Open Food Facts",
```

- [ ] **Step 3: Add Spanish keys**

In `src/locales/langs/es/common.json`, after `"scanUse": "Usar",` inside `products`, insert:

```json
    "consultEanCheck": "Validar en EAN Check",
    "consultOpenFoodFacts": "Ver en Open Food Facts",
```

- [ ] **Step 4: Confirm JSON parses**

Run:

```bash
node -e "['pt','en','es'].forEach((lang) => { const j = require('./src/locales/langs/' + lang + '/common.json'); if (!j.products.consultEanCheck || !j.products.consultOpenFoodFacts) throw new Error(lang); console.log(lang, j.products.consultEanCheck, '|', j.products.consultOpenFoodFacts); })"
```

Expected: three lines with the labels from the spec. No throw.

- [ ] **Step 5: Commit**

Skip. Do not commit unless the user asks.

---

### Task 3: Wire consult buttons on ProductForm

**Files:**
- Modify: `src/sections/inventory/product/product-form.tsx`

**Interfaces:**
- Consumes: `buildEanCheckIdentifierUrl(raw: string): string | null` and `buildOpenFoodFactsProductUrl(raw: string): string | null` from `src/api/ean-consult-urls.ts`
- Consumes: `normalizeProductBarcode` and `isLookupBarcode` already imported in `product-form.tsx`
- Consumes: `products.consultEanCheck` and `products.consultOpenFoodFacts`
- Produces: two outlined buttons on the Propriedades EAN row

- [ ] **Step 1: Import the URL helpers**

In `src/sections/inventory/product/product-form.tsx`, add after the existing `src/api/open-food-facts` import:

```ts
import {
  buildEanCheckIdentifierUrl,
  buildOpenFoodFactsProductUrl,
} from 'src/api/ean-consult-urls';
```

Keep `Button` from `@mui/material/Button` (already imported). Run eslint `--fix` later so `perfectionist` places the new import.

- [ ] **Step 2: Watch EAN and add open helpers**

After the existing watches near `const productType = watch('type') as ProductType;`, add:

```ts
  const watchedEan = watch('ean') || '';
  const canConsultEan = isLookupBarcode(normalizeProductBarcode(watchedEan));
```

After `lookupBarcode`, add:

```ts
  const openConsultUrl = (url: string | null) => {
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleConsultEanCheck = () => {
    openConsultUrl(buildEanCheckIdentifierUrl(watchedEan));
  };

  const handleConsultOpenFoodFacts = () => {
    openConsultUrl(buildOpenFoodFactsProductUrl(watchedEan));
  };
```

- [ ] **Step 3: Render the two buttons on the EAN row**

Replace the EAN `Stack` in `renderProperties` (the stack that currently holds `Field.Text name="ean"` and the lookup `LoadingButton`) with:

```tsx
            <Stack
              spacing={1}
              useFlexGap
              flexWrap="wrap"
              direction={{ xs: 'column', sm: 'row' }}
              alignItems={{ sm: 'flex-start' }}
            >
              <Field.Text
                name="ean"
                label="Código de Barras (EAN-13 / GTIN)"
                placeholder="7890000000000"
                sx={{ flex: 1, minWidth: 0 }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <Iconify icon="solar:qr-code-bold" sx={{ color: 'text.disabled' }} />
                    </InputAdornment>
                  ),
                }}
              />
              <LoadingButton
                variant="outlined"
                loading={lookupLoading}
                onClick={handleLookupBarcode}
                sx={{ flexShrink: 0, mt: { sm: 1 } }}
              >
                {t('products.lookupBarcode')}
              </LoadingButton>
              <Button
                variant="outlined"
                disabled={!canConsultEan}
                onClick={handleConsultEanCheck}
                sx={{ flexShrink: 0, mt: { sm: 1 } }}
              >
                {t('products.consultEanCheck')}
              </Button>
              <Button
                variant="outlined"
                disabled={!canConsultEan}
                onClick={handleConsultOpenFoodFacts}
                sx={{ flexShrink: 0, mt: { sm: 1 } }}
              >
                {t('products.consultOpenFoodFacts')}
              </Button>
            </Stack>
```

Do not change `handleLookupBarcode`, the top lookup button, or the scan dialog.

- [ ] **Step 4: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/inventory/product/product-form.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/inventory/product/product-form.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: zero errors and zero warnings.

- [ ] **Step 5: Commit**

Skip. Do not commit unless the user asks.

---

### Task 4: Final verification

**Files:**
- Test: `src/api/ean-consult-urls.test.ts`
- Test: `src/api/open-food-facts.test.ts`

- [ ] **Step 1: Run unit tests for this slice**

Run:

```bash
./node_modules/.bin/vitest run src/api/ean-consult-urls.test.ts src/api/open-food-facts.test.ts
```

Expected: all listed tests PASS.

- [ ] **Step 2: Run full Vitest**

Run:

```bash
./node_modules/.bin/vitest run
```

Expected: all project tests PASS.

- [ ] **Step 3: Manual edit**

Open `http://localhost:8080/dashboard/products/dS8nt6pggMVVdzb9nuru/edit`.

1. Open **Propriedades**. Confirm **Validar no EAN Check** and **Ver no Open Food Facts** sit after **Buscar pelo código**.
2. If the saved EAN is a lookup barcode, both consult buttons are enabled.
3. Set EAN to `7894900700015` if it is not already. Click **Validar no EAN Check**. A new tab opens `https://eancheck.com/barcode-identifier?q=7894900700015`. The ERP tab stays on the edit page.
4. Click **Ver no Open Food Facts**. A new tab opens `https://world.openfoodfacts.org/product/7894900700015`.
5. Type `123` in EAN. Both consult buttons disable. **Buscar pelo código** still exists.
6. Do not click save unless you intend to change the product.

- [ ] **Step 4: Manual create**

Open `http://localhost:8080/dashboard/products/create`.

1. Consult buttons are visible and disabled while EAN is empty.
2. Type `7894900700015`. Both consult buttons enable and open the same two URLs.
3. Type `789.4900 700015`. Buttons stay enabled and the opened URLs still use `7894900700015`.
4. Scan via **Buscar pelo código** still fills EAN. After a valid scan, consult buttons enable. Do not auto-open a tab.

- [ ] **Step 5: Lint all slice TypeScript files**

Run:

```bash
./node_modules/.bin/eslint --fix src/api/ean-consult-urls.ts src/api/ean-consult-urls.test.ts src/sections/inventory/product/product-form.tsx
./node_modules/.bin/eslint --max-warnings=0 src/api/ean-consult-urls.ts src/api/ean-consult-urls.test.ts src/sections/inventory/product/product-form.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: zero errors and zero warnings.
