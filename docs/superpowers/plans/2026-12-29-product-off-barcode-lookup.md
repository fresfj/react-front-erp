# Product Barcode Lookup (Open Food Facts) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user fill empty product fields from Open Food Facts by clicking **Buscar pelo código** on create and edit.

**Architecture:** Typed helper in `src/api/open-food-facts.ts` owns normalize, validate, fetch, map, and empty-field fill. `ProductForm` only calls the helper and toasts. No camera, no auto-lookup, no paid catalog.

**Tech Stack:** React 18, MUI 5, React Hook Form, Vitest, Open Food Facts API v2, i18n `common.json` pt/en/es.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-29-product-off-barcode-lookup-design.md`
- Source: Open Food Facts only. No Cosmos, SI5, or paid catalog in this slice.
- Trigger: Button **Buscar pelo código** beside the EAN field. No auto-lookup on digit count. No camera in this slice.
- Screens: Same `ProductForm` on create and edit. The products list does not call the API.
- Fill rule: Write a field only when it is empty (trimmed). Never overwrite a value the user already typed or uploaded.
- Name: `product_name_pt`, else `product_name`.
- SKU: If SKU is empty, copy the normalized EAN.
- Description: If empty, join brand and quantity with ` · ` when those values exist.
- Image: If `imageUrl` is empty, set the Open Food Facts `image_front_url` string. Existing save already keeps a string URL.
- Untouched: Price, NCM, CEST, stock, type, category, unit, supplier, fiscal fields.
- Review: Lookup never saves the product. The user reviews and clicks save.
- Errors: Invalid/short code, product not found, network/API failure. Toast in the active language. Form stays usable.
- Request: `GET https://world.openfoodfacts.org/api/v2/product/{ean}.json?fields=code,product_name,product_name_pt,brands,quantity,image_front_url`
- `status !== 1` or missing product → `null`. HTTP or network failure throws.
- Do not send secrets. Browser `fetch` cannot set `User-Agent`; that is acceptable for this slice.
- i18n keys under `products.*` in `src/locales/langs/{pt,en,es}/common.json`
- Before finishing any `.ts`/`.tsx`: `./node_modules/.bin/eslint --fix` + `./node_modules/.bin/eslint --max-warnings=0` on touched files + `./node_modules/.bin/tsc --noEmit`
- Do not change POS scan, catalog cache, or session strip
- Work from the `feat/pos-camera-scan` worktree unless a new branch is created at execution time

## File map

| File | Responsibility |
|------|----------------|
| `src/api/open-food-facts.ts` | Normalize, validate, fetch, map, empty-field patch |
| `src/api/open-food-facts.test.ts` | Unit tests with mocked `fetch` |
| `src/locales/langs/{pt,en,es}/common.json` | Lookup strings |
| `src/sections/inventory/product/product-form.tsx` | Button + apply patch + toasts |

---

### Task 1: Open Food Facts helper (TDD)

**Files:**
- Create: `src/api/open-food-facts.ts`
- Create: `src/api/open-food-facts.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `normalizeProductBarcode(raw: string): string`
  - `isLookupBarcode(code: string): boolean`
  - `buildOpenFoodFactsDescription(brands?: string, quantity?: string): string`
  - `OpenFoodFactsProduct = { ean: string; name: string; brands?: string; quantity?: string; imageUrl?: string }`
  - `lookupOpenFoodFactsProduct(ean: string): Promise<OpenFoodFactsProduct | null>`
  - `OpenFoodFactsFormSlice = { name: string; sku: string; description?: string; imageUrl?: unknown }`
  - `buildOpenFoodFactsEmptyPatch(current: OpenFoodFactsFormSlice, found: OpenFoodFactsProduct): Partial<OpenFoodFactsFormSlice>`

- [ ] **Step 1: Write the failing test**

Create `src/api/open-food-facts.test.ts`:

```ts
import { it, vi, expect, describe, afterEach } from 'vitest';

import {
  isLookupBarcode,
  normalizeProductBarcode,
  lookupOpenFoodFactsProduct,
  buildOpenFoodFactsDescription,
  buildOpenFoodFactsEmptyPatch,
} from './open-food-facts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('normalizeProductBarcode', () => {
  it('keeps digits only', () => {
    expect(normalizeProductBarcode(' 789.1000 248768 ')).toBe('7891000248768');
  });
});

describe('isLookupBarcode', () => {
  it('accepts 8, 12, 13 and 14 digits', () => {
    expect(isLookupBarcode('12345678')).toBe(true);
    expect(isLookupBarcode('123456789012')).toBe(true);
    expect(isLookupBarcode('7891000248768')).toBe(true);
    expect(isLookupBarcode('17891000248768')).toBe(true);
  });

  it('rejects other lengths', () => {
    expect(isLookupBarcode('1234567')).toBe(false);
    expect(isLookupBarcode('123456789012345')).toBe(false);
    expect(isLookupBarcode('')).toBe(false);
  });
});

describe('buildOpenFoodFactsDescription', () => {
  it('joins brand and quantity', () => {
    expect(buildOpenFoodFactsDescription('Nestlé', '41.5 g')).toBe('Nestlé · 41.5 g');
  });

  it('omits blanks', () => {
    expect(buildOpenFoodFactsDescription('Nestlé', '')).toBe('Nestlé');
    expect(buildOpenFoodFactsDescription(undefined, '1 kg')).toBe('1 kg');
    expect(buildOpenFoodFactsDescription('', '')).toBe('');
  });
});

describe('lookupOpenFoodFactsProduct', () => {
  it('maps product_name_pt over product_name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          product: {
            code: '7891000248768',
            product_name: 'KitKat',
            product_name_pt: 'KitKat BR',
            brands: 'Nestlé',
            quantity: '41.5 g',
            image_front_url: 'https://images.openfoodfacts.org/kitkat.jpg',
          },
        }),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).resolves.toEqual({
      ean: '7891000248768',
      name: 'KitKat BR',
      brands: 'Nestlé',
      quantity: '41.5 g',
      imageUrl: 'https://images.openfoodfacts.org/kitkat.jpg',
    });
  });

  it('returns null when status is 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: 0 }),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).resolves.toBeNull();
  });

  it('throws when the HTTP response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({}),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).rejects.toThrow(
      'Open Food Facts HTTP 503'
    );
  });

  it('returns a product with an empty name when the catalog has no name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 1,
          product: {
            code: '7891000248768',
            brands: 'Nestlé',
            quantity: '41.5 g',
          },
        }),
      })
    );

    await expect(lookupOpenFoodFactsProduct('7891000248768')).resolves.toEqual({
      ean: '7891000248768',
      name: '',
      brands: 'Nestlé',
      quantity: '41.5 g',
      imageUrl: undefined,
    });
  });

  it('throws when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    await expect(lookupOpenFoodFactsProduct('7891000248768')).rejects.toThrow('network down');
  });
});

describe('buildOpenFoodFactsEmptyPatch', () => {
  const found = {
    ean: '7891000248768',
    name: 'KitKat',
    brands: 'Nestlé',
    quantity: '41.5 g',
    imageUrl: 'https://images.openfoodfacts.org/kitkat.jpg',
  };

  it('fills only empty fields', () => {
    expect(
      buildOpenFoodFactsEmptyPatch(
        { name: '', sku: '', description: '', imageUrl: null },
        found
      )
    ).toEqual({
      name: 'KitKat',
      sku: '7891000248768',
      description: 'Nestlé · 41.5 g',
      imageUrl: 'https://images.openfoodfacts.org/kitkat.jpg',
    });
  });

  it('does not overwrite filled fields', () => {
    expect(
      buildOpenFoodFactsEmptyPatch(
        {
          name: 'Já preenchido',
          sku: 'SKU-1',
          description: 'Desc',
          imageUrl: 'https://cdn.example/a.webp',
        },
        found
      )
    ).toEqual({});
  });

  it('does not set name when the catalog name is empty', () => {
    expect(
      buildOpenFoodFactsEmptyPatch(
        { name: '', sku: '', description: '', imageUrl: null },
        { ean: '7891000248768', name: '', brands: 'Nestlé', quantity: '41.5 g' }
      )
    ).toEqual({
      sku: '7891000248768',
      description: 'Nestlé · 41.5 g',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `yarn vitest run src/api/open-food-facts.test.ts`

Expected: FAIL with cannot find module `./open-food-facts`

- [ ] **Step 3: Write minimal implementation**

Create `src/api/open-food-facts.ts`:

```ts
export type OpenFoodFactsProduct = {
  ean: string;
  name: string;
  brands?: string;
  quantity?: string;
  imageUrl?: string;
};

export type OpenFoodFactsFormSlice = {
  name: string;
  sku: string;
  description?: string;
  imageUrl?: unknown;
};

const OFF_PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product';
const OFF_FIELDS = 'code,product_name,product_name_pt,brands,quantity,image_front_url';

export function normalizeProductBarcode(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function isLookupBarcode(code: string): boolean {
  return code.length === 8 || code.length === 12 || code.length === 13 || code.length === 14;
}

export function buildOpenFoodFactsDescription(brands?: string, quantity?: string): string {
  return [brands?.trim(), quantity?.trim()].filter(Boolean).join(' · ');
}

function isBlank(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === 'string') return value.trim() === '';
  return false;
}

export function buildOpenFoodFactsEmptyPatch(
  current: OpenFoodFactsFormSlice,
  found: OpenFoodFactsProduct
): Partial<OpenFoodFactsFormSlice> {
  const patch: Partial<OpenFoodFactsFormSlice> = {};

  if (isBlank(current.name) && found.name.trim()) {
    patch.name = found.name.trim();
  }
  if (isBlank(current.sku) && found.ean) {
    patch.sku = found.ean;
  }

  const description = buildOpenFoodFactsDescription(found.brands, found.quantity);
  if (isBlank(current.description) && description) {
    patch.description = description;
  }
  if (isBlank(current.imageUrl) && found.imageUrl) {
    patch.imageUrl = found.imageUrl;
  }

  return patch;
}

export async function lookupOpenFoodFactsProduct(
  ean: string
): Promise<OpenFoodFactsProduct | null> {
  const code = normalizeProductBarcode(ean);
  const url = `${OFF_PRODUCT_URL}/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Open Food Facts HTTP ${response.status}`);
  }

  const payload = (await response.json()) as {
    status?: number;
    product?: {
      code?: string;
      product_name?: string;
      product_name_pt?: string;
      brands?: string;
      quantity?: string;
      image_front_url?: string;
    };
  };

  if (payload.status !== 1 || !payload.product) return null;

  const name = (payload.product.product_name_pt || payload.product.product_name || '').trim();
  const brands = payload.product.brands?.trim() || undefined;
  const quantity = payload.product.quantity?.trim() || undefined;
  const imageUrl = payload.product.image_front_url?.trim() || undefined;

  return {
    ean: code,
    name,
    brands,
    quantity,
    imageUrl,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `yarn vitest run src/api/open-food-facts.test.ts`

Expected: PASS

- [ ] **Step 5: Lint and typecheck**

```bash
./node_modules/.bin/eslint --fix src/api/open-food-facts.ts src/api/open-food-facts.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/api/open-food-facts.ts src/api/open-food-facts.test.ts
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 6: Commit**

```bash
git add src/api/open-food-facts.ts src/api/open-food-facts.test.ts
git commit -m "$(cat <<'EOF'
feat(products): add Open Food Facts barcode lookup helper

EOF
)"
```

---

### Task 2: i18n strings

**Files:**
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Consumes: nothing
- Produces: `products.lookupBarcode`, `products.lookupBarcodeInvalid`, `products.lookupBarcodeNotFound`, `products.lookupBarcodeError`, `products.lookupBarcodeSuccess`

- [ ] **Step 1: Add Portuguese keys**

In `src/locales/langs/pt/common.json`, the root `"products"` object currently has:

```json
    "errorMissingEnterprise": "Empresa não configurada na sessão",
    "types": {
```

Insert the lookup keys between those two lines so the block becomes:

```json
    "errorMissingEnterprise": "Empresa não configurada na sessão",
    "lookupBarcode": "Buscar pelo código",
    "lookupBarcodeInvalid": "Código de barras inválido",
    "lookupBarcodeNotFound": "Produto não encontrado no Open Food Facts",
    "lookupBarcodeError": "Não foi possível consultar o código de barras",
    "lookupBarcodeSuccess": "Dados preenchidos a partir do código de barras. Revise antes de salvar.",
    "types": {
```

Do not edit other `"errorMissingEnterprise"` keys outside root `"products"`.

- [ ] **Step 2: Add English keys**

In `src/locales/langs/en/common.json`, root `"products"`:

```json
    "errorMissingEnterprise": "Enterprise is not configured in this session",
    "lookupBarcode": "Look up barcode",
    "lookupBarcodeInvalid": "Invalid barcode",
    "lookupBarcodeNotFound": "Product not found on Open Food Facts",
    "lookupBarcodeError": "Could not look up the barcode",
    "lookupBarcodeSuccess": "Fields filled from the barcode. Review before saving.",
    "types": {
```

- [ ] **Step 3: Add Spanish keys**

In `src/locales/langs/es/common.json`, root `"products"`:

```json
    "errorMissingEnterprise": "Empresa no configurada en la sesión",
    "lookupBarcode": "Buscar por el código",
    "lookupBarcodeInvalid": "Código de barras inválido",
    "lookupBarcodeNotFound": "Producto no encontrado en Open Food Facts",
    "lookupBarcodeError": "No se pudo consultar el código de barras",
    "lookupBarcodeSuccess": "Datos completados a partir del código de barras. Revise antes de guardar.",
    "types": {
```

- [ ] **Step 4: Commit**

```bash
git add src/locales/langs/pt/common.json src/locales/langs/en/common.json src/locales/langs/es/common.json
git commit -m "$(cat <<'EOF'
feat(products): add barcode lookup translations

EOF
)"
```

---

### Task 3: Wire ProductForm button

**Files:**
- Modify: `src/sections/inventory/product/product-form.tsx`

**Interfaces:**
- Consumes:
  - `normalizeProductBarcode`, `isLookupBarcode`, `lookupOpenFoodFactsProduct`, `buildOpenFoodFactsEmptyPatch` from `src/api/open-food-facts.ts`
  - i18n keys from Task 2
- Produces: working lookup on create and edit

- [ ] **Step 1: Import helper and LoadingButton already exists**

Add import with the other `src/api/**` imports. Run `eslint --fix` afterwards so `perfectionist/sort-imports` and `perfectionist/sort-named-imports` reorder by line length:

```ts
import {
  isLookupBarcode,
  normalizeProductBarcode,
  lookupOpenFoodFactsProduct,
  buildOpenFoodFactsEmptyPatch,
} from 'src/api/open-food-facts';
```

`useState` is already imported.

Add `getValues` to the `useForm` destructure:

```ts
  const {
    reset,
    watch,
    setValue,
    getValues,
    handleSubmit,
    formState: { isSubmitting },
  } = methods;
```

Add state next to the existing `useState` calls (after `comboPickQty`):

```ts
  const [lookupLoading, setLookupLoading] = useState(false);
```

- [ ] **Step 2: Add the lookup handler**

Place above `onSubmit`:

```ts
  const handleLookupBarcode = async () => {
    const ean = normalizeProductBarcode(getValues('ean') || '');
    if (!isLookupBarcode(ean)) {
      toast.error(t('products.lookupBarcodeInvalid'));
      return;
    }

    setLookupLoading(true);
    try {
      const found = await lookupOpenFoodFactsProduct(ean);
      if (!found) {
        toast.error(t('products.lookupBarcodeNotFound'));
        return;
      }

      const patch = buildOpenFoodFactsEmptyPatch(
        {
          name: getValues('name') || '',
          sku: getValues('sku') || '',
          description: getValues('description') || '',
          imageUrl: getValues('imageUrl'),
        },
        found
      );

      if (patch.name !== undefined) setValue('name', patch.name, { shouldDirty: true });
      if (patch.sku !== undefined) setValue('sku', patch.sku, { shouldDirty: true });
      if (patch.description !== undefined) {
        setValue('description', patch.description, { shouldDirty: true });
      }
      if (patch.imageUrl !== undefined) {
        setValue('imageUrl', patch.imageUrl, { shouldDirty: true });
      }

      setValue('ean', ean, { shouldDirty: true });
      toast.success(t('products.lookupBarcodeSuccess'));
    } catch (error) {
      console.error(error);
      toast.error(t('products.lookupBarcodeError'));
    } finally {
      setLookupLoading(false);
    }
  };
```

Writing the normalized EAN back into the field is allowed: it is the same code, digits only.

- [ ] **Step 3: Put the button beside the EAN field**

The EAN field currently sits in `renderProperties`, inside the 2-column `Box` grid, next to SKU. Keep it in that grid cell. Replace only the EAN `Field.Text` with a `Stack` that holds the field and the button:

```tsx
            <Stack
              spacing={1}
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
            </Stack>
```

`LoadingButton`, `Stack`, and `t` are already used in this file. `Field.Upload` / `SingleFilePreview` already render a string `imageUrl` as an image.

- [ ] **Step 4: Lint and typecheck**

```bash
./node_modules/.bin/eslint --fix src/sections/inventory/product/product-form.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/inventory/product/product-form.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 5: Commit**

```bash
git add src/sections/inventory/product/product-form.tsx
git commit -m "$(cat <<'EOF'
feat(products): look up barcode on the product form

EOF
)"
```

---

### Task 4: Final verification

**Files:**
- None new

- [ ] **Step 1: Unit tests**

Run: `yarn vitest run src/api/open-food-facts.test.ts`

Expected: PASS

- [ ] **Step 2: Lint + tsc**

```bash
./node_modules/.bin/eslint --max-warnings=0 src/api/open-food-facts.ts src/api/open-food-facts.test.ts src/sections/inventory/product/product-form.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: 0 errors, 0 warnings

- [ ] **Step 3: Manual checklist**

1. Open `/dashboard/products/create`
2. Type `7891000248768`, click **Buscar pelo código**
3. Name fills with KitKat (or `product_name_pt`), SKU fills with the EAN, and the details upload shows the Open Food Facts image URL
4. Type a name first, lookup again, confirm the typed name stays
5. Lookup `00000000` or a short code: invalid toast, no request
6. Repeat on `/dashboard/products/:id/edit` without overwriting existing name
7. Confirm price, NCM, stock, type, and category stay unchanged after lookup
8. Confirm lookup does not save; the user still clicks save

- [ ] **Step 4: Amplify skip-build**

This slice adds no dependency. Run: `yarn check:amplify --skip-build`

Expected: PASS
