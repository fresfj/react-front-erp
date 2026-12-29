# Product Barcode Scan + Lookup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On product create and edit, **Buscar pelo código** opens a camera scanner, fills EAN, looks up Open Food Facts, and sets category to **Outros** when no match exists.

**Architecture:** Extract the POS camera start/detect/stop path into a shared helper. `ProductBarcodeScanDialog` is a slim camera + manual dialog. `ProductForm` owns lookup, empty-field fill, and category fallback. POS keeps its cart scan dialog.

**Tech Stack:** React 18, MUI 5, React Hook Form, Vitest, `BarcodeDetector`, `@zxing/browser`, Open Food Facts API v2, i18n `common.json` pt/en/es.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-29-product-barcode-scan-lookup-design.md`
- Screens: create and edit. Same `ProductForm`.
- Buttons: **Buscar pelo código** at the top of the form **and** beside the EAN field. Both open the same scan dialog.
- Click action: open the scanner. Do not look up the typed EAN until a code is read or entered in the dialog.
- After read: close the dialog, write the normalized EAN, run Open Food Facts lookup immediately.
- Fill rule: write name, SKU, description, and image only when empty. Never overwrite a value already typed or uploaded.
- Category on create: if lookup succeeds and category is still `Açaí Processado` or empty, set **Outros**. If the user already changed category, keep that choice.
- Category on edit: keep the saved product category. If saved category is empty, apply **Outros**.
- Category match: case-insensitive. Fallback label is `Outros` or `Outro`.
- Lookup never saves the product.
- Camera: HTTPS or localhost; rear camera preferred; `BarcodeDetector` when present, else `@zxing/browser`.
- POS scan dialog keeps cart, +/−, and clear. Only the camera path is shared.
- i18n in `src/locales/langs/{pt,en,es}/common.json`.
- Before finishing any `.ts`/`.tsx`: `./node_modules/.bin/eslint --fix` + `./node_modules/.bin/eslint --max-warnings=0` on touched files + `./node_modules/.bin/tsc --noEmit`.
- Do not commit unless the user asks.

## File map

| File | Responsibility |
|------|----------------|
| `src/sections/inventory/product/product-category-fallback.ts` | **Outros** rule after successful lookup |
| `src/sections/inventory/product/product-category-fallback.test.ts` | Unit tests for category fallback |
| `src/sections/shared/barcode-camera-scan.ts` | Shared camera attach/detect/stop |
| `src/sections/pos/pos-camera-access.ts` | Secure context + getUserMedia (already exists) |
| `src/sections/pos/pos-barcode-scan-dialog.tsx` | POS cart scanner; uses shared camera |
| `src/sections/inventory/product/product-barcode-scan-dialog.tsx` | Slim product scanner |
| `src/sections/inventory/product/product-form.tsx` | Top button, dialog, lookup, category |
| `src/locales/langs/{pt,en,es}/common.json` | Scan dialog strings |

---

### Task 1: Category fallback helper (TDD)

**Files:**
- Create: `src/sections/inventory/product/product-category-fallback.ts`
- Create: `src/sections/inventory/product/product-category-fallback.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `PRODUCT_CREATE_DEFAULT_CATEGORY = 'Açaí Processado'`
  - `resolveLookupCategory(input: { currentCategory?: string; options: string[]; isEdit: boolean; savedCategory?: string }): string | undefined`
  - Returns the next category to write, or `undefined` when the current value must stay.

- [ ] **Step 1: Write the failing test**

Create `src/sections/inventory/product/product-category-fallback.test.ts`:

```ts
import { it, expect, describe } from 'vitest';

import {
  resolveLookupCategory,
  PRODUCT_CREATE_DEFAULT_CATEGORY,
} from './product-category-fallback';

const OPTIONS = ['Açaí Processado', 'Insumos', 'Outros'];

describe('resolveLookupCategory', () => {
  it('sets Outros on create when category is still the default', () => {
    expect(
      resolveLookupCategory({
        currentCategory: PRODUCT_CREATE_DEFAULT_CATEGORY,
        options: OPTIONS,
        isEdit: false,
      })
    ).toBe('Outros');
  });

  it('sets Outros on create when category is empty', () => {
    expect(
      resolveLookupCategory({
        currentCategory: '',
        options: OPTIONS,
        isEdit: false,
      })
    ).toBe('Outros');
  });

  it('keeps a category the user already chose on create', () => {
    expect(
      resolveLookupCategory({
        currentCategory: 'Insumos',
        options: OPTIONS,
        isEdit: false,
      })
    ).toBeUndefined();
  });

  it('keeps the saved category on edit', () => {
    expect(
      resolveLookupCategory({
        currentCategory: 'Açaí Processado',
        options: OPTIONS,
        isEdit: true,
        savedCategory: 'Açaí Processado',
      })
    ).toBeUndefined();
  });

  it('sets Outros on edit when saved category is empty', () => {
    expect(
      resolveLookupCategory({
        currentCategory: '',
        options: OPTIONS,
        isEdit: true,
        savedCategory: '',
      })
    ).toBe('Outros');
  });

  it('matches Outro when that is the option label', () => {
    expect(
      resolveLookupCategory({
        currentCategory: PRODUCT_CREATE_DEFAULT_CATEGORY,
        options: ['Açaí Processado', 'Outro'],
        isEdit: false,
      })
    ).toBe('Outro');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `./node_modules/.bin/vitest run src/sections/inventory/product/product-category-fallback.test.ts`

Expected: FAIL with cannot find module `./product-category-fallback`

- [ ] **Step 3: Write minimal implementation**

Create `src/sections/inventory/product/product-category-fallback.ts`:

```ts
export const PRODUCT_CREATE_DEFAULT_CATEGORY = 'Açaí Processado';

type ResolveLookupCategoryInput = {
  currentCategory?: string;
  options: string[];
  isEdit: boolean;
  savedCategory?: string;
};

function normalizeCategory(value?: string): string {
  return value?.trim() ?? '';
}

function findOutrosOption(options: string[]): string {
  const match = options.find((option) => /^(outros|outro)$/i.test(option.trim()));
  return match?.trim() || 'Outros';
}

export function resolveLookupCategory({
  currentCategory,
  options,
  isEdit,
  savedCategory,
}: ResolveLookupCategoryInput): string | undefined {
  const current = normalizeCategory(currentCategory);
  const saved = normalizeCategory(savedCategory);

  if (isEdit && saved) {
    return undefined;
  }

  if (!isEdit && current && current.toLowerCase() !== PRODUCT_CREATE_DEFAULT_CATEGORY.toLowerCase()) {
    return undefined;
  }

  return findOutrosOption(options);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `./node_modules/.bin/vitest run src/sections/inventory/product/product-category-fallback.test.ts`

Expected: PASS, 6 tests

- [ ] **Step 5: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/inventory/product/product-category-fallback.ts src/sections/inventory/product/product-category-fallback.test.ts
./node_modules/.bin/eslint --max-warnings=0 src/sections/inventory/product/product-category-fallback.ts src/sections/inventory/product/product-category-fallback.test.ts
./node_modules/.bin/tsc --noEmit
```

Expected: zero errors and zero warnings

---

### Task 2: i18n strings

**Files:**
- Modify: `src/locales/langs/pt/common.json`
- Modify: `src/locales/langs/en/common.json`
- Modify: `src/locales/langs/es/common.json`

**Interfaces:**
- Consumes: existing `products.lookupBarcode*`
- Produces keys under `products`:
  - `scanTitle`
  - `scanHint`
  - `scanManualPlaceholder`
  - `scanUse`

- [ ] **Step 1: Add Portuguese keys**

In `src/locales/langs/pt/common.json`, inside `"products"`, immediately after `"lookupBarcodeSuccess"`, insert:

```json
    "scanTitle": "Ler código de barras",
    "scanHint": "Aponte a câmera para o código. Também vale digitar ou usar o leitor USB.",
    "scanManualPlaceholder": "Digite ou leia o código",
    "scanUse": "Usar",
```

- [ ] **Step 2: Add English keys**

In `src/locales/langs/en/common.json`, inside `"products"`, immediately after `"lookupBarcodeSuccess"`, insert:

```json
    "scanTitle": "Scan barcode",
    "scanHint": "Point the camera at the barcode. Typing or a USB scanner also works.",
    "scanManualPlaceholder": "Type or scan the code",
    "scanUse": "Use",
```

- [ ] **Step 3: Add Spanish keys**

In `src/locales/langs/es/common.json`, inside `"products"`, immediately after `"lookupBarcodeSuccess"`, insert:

```json
    "scanTitle": "Leer código de barras",
    "scanHint": "Apunte la cámara al código. También puede escribirlo o usar el lector USB.",
    "scanManualPlaceholder": "Escriba o lea el código",
    "scanUse": "Usar",
```

- [ ] **Step 4: Confirm JSON parses**

Run: `node -e "['pt','en','es'].forEach((lng)=>JSON.parse(require('fs').readFileSync('src/locales/langs/'+lng+'/common.json','utf8')))"`

Expected: no output, exit 0

---

### Task 3: Shared camera helper + POS wiring

**Files:**
- Create: `src/sections/shared/barcode-camera-scan.ts`
- Modify: `src/sections/pos/pos-barcode-scan-dialog.tsx`

**Interfaces:**
- Consumes: `canRequestPosCamera`, `requestPosCameraStream`, `resolvePosCameraErrorKey` from `src/sections/pos/pos-camera-access.ts`
- Produces:
  - `attachBarcodeCameraScan(video: HTMLVideoElement, options: { isPaused: () => boolean; onCode: (code: string) => void; onIdle: () => void; onError: (error: unknown) => void }): () => void`
  - Returned function stops interval/ZXing and camera tracks.

- [ ] **Step 1: Create the shared helper**

Create `src/sections/shared/barcode-camera-scan.ts`:

```ts
import {
  canRequestPosCamera,
  requestPosCameraStream,
} from 'src/sections/pos/pos-camera-access';

type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorInstance;

type AttachBarcodeCameraScanOptions = {
  isPaused: () => boolean;
  onCode: (code: string) => void;
  onIdle: () => void;
  onError: (error: unknown) => void;
};

const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];

export function attachBarcodeCameraScan(
  videoEl: HTMLVideoElement,
  { isPaused, onCode, onIdle, onError }: AttachBarcodeCameraScanOptions
): () => void {
  let cancelled = false;
  let intervalId: number | null = null;
  let zxingControls: { stop: () => void } | null = null;

  const stopTracks = () => {
    const media = videoEl.srcObject as MediaStream | null;
    media?.getTracks().forEach((track) => track.stop());
    videoEl.srcObject = null;
  };

  const cleanup = () => {
    cancelled = true;
    if (intervalId !== null) window.clearInterval(intervalId);
    zxingControls?.stop();
    stopTracks();
  };

  async function start() {
    try {
      if (
        !canRequestPosCamera({
          isSecureContext: window.isSecureContext,
          mediaDevices: navigator.mediaDevices,
        })
      ) {
        onError(Object.assign(new Error('insecure'), { name: 'SecurityError' }));
        return;
      }

      const stream = await requestPosCameraStream();
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      videoEl.srcObject = stream;
      await videoEl.play().catch(() => {});
      if (cancelled) return;

      if ('BarcodeDetector' in window) {
        const Detector = (window as unknown as { BarcodeDetector: BarcodeDetectorCtor })
          .BarcodeDetector;
        const detector = new Detector({ formats: BARCODE_FORMATS });

        intervalId = window.setInterval(async () => {
          if (isPaused() || videoEl.readyState < 2) return;
          const codes = await detector.detect(videoEl);
          const raw = codes[0]?.rawValue?.trim();
          if (raw) onCode(raw);
          else onIdle();
        }, 250);
        return;
      }

      const { BrowserMultiFormatReader } = await import('@zxing/browser');
      if (cancelled) return;

      const reader = new BrowserMultiFormatReader();
      zxingControls = await reader.decodeFromStream(stream, videoEl, (result) => {
        if (isPaused()) return;
        const text = result?.getText()?.trim();
        if (text) onCode(text);
        else onIdle();
      });

      if (cancelled) {
        zxingControls?.stop();
        stopTracks();
        zxingControls = null;
      }
    } catch (error) {
      if (!cancelled) onError(error);
    }
  }

  start();
  return cleanup;
}
```

- [ ] **Step 2: Point POS dialog at the helper**

In `src/sections/pos/pos-barcode-scan-dialog.tsx`:

1. Import `attachBarcodeCameraScan` from `src/sections/shared/barcode-camera-scan`.
2. Keep `resolvePosCameraErrorKey` import for toasts.
3. Remove local `BarcodeDetector` types.
4. Replace the body of `handleVideoRef` start/cleanup with:

```ts
      const stop = attachBarcodeCameraScan(videoEl, {
        isPaused: () => pausedRef.current,
        onCode: (code) => onCodeRef.current(code, 'camera'),
        onIdle: () => onCameraIdleRef.current(),
        onError: (error) => {
          toast.error(
            t(
              resolvePosCameraErrorKey(error, {
                isSecureContext: window.isSecureContext,
              })
            )
          );
        },
      });

      cleanupRegistry.set(videoEl, stop);
```

Keep `cleanupRegistry`, `stopCameraForElement`, open/close stop behavior, cart UI, and manual field unchanged.

- [ ] **Step 3: Lint, typecheck, and existing camera tests**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/shared/barcode-camera-scan.ts src/sections/pos/pos-barcode-scan-dialog.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/shared/barcode-camera-scan.ts src/sections/pos/pos-barcode-scan-dialog.tsx
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run src/sections/pos/pos-camera-access.test.ts
```

Expected: zero ESLint issues, `tsc` clean, camera access tests PASS

---

### Task 4: Product scan dialog

**Files:**
- Create: `src/sections/inventory/product/product-barcode-scan-dialog.tsx`

**Interfaces:**
- Consumes: `attachBarcodeCameraScan`, `resolvePosCameraErrorKey`, `normalizeProductBarcode`, `isLookupBarcode`
- Produces: `ProductBarcodeScanDialog({ open, onClose, onCode }: { open: boolean; onClose: () => void; onCode: (code: string) => void })`
- `onCode` receives a normalized 8/12/13/14-digit code. Invalid codes toast and keep the dialog open.

- [ ] **Step 1: Create the slim dialog**

Create `src/sections/inventory/product/product-barcode-scan-dialog.tsx`:

```tsx
import { useRef, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import DialogTitle from '@mui/material/DialogTitle';
import useMediaQuery from '@mui/material/useMediaQuery';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';

import { isLookupBarcode, normalizeProductBarcode } from 'src/api/open-food-facts';

import { useTranslate } from 'src/locales';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { resolvePosCameraErrorKey } from 'src/sections/pos/pos-camera-access';
import { attachBarcodeCameraScan } from 'src/sections/shared/barcode-camera-scan';

type Props = {
  open: boolean;
  onClose: () => void;
  onCode: (code: string) => void;
};

const cleanupRegistry = new WeakMap<HTMLVideoElement, () => void>();

export function ProductBarcodeScanDialog({ open, onClose, onCode }: Props) {
  const { t } = useTranslate('common');
  const theme = useTheme();
  const isXs = useMediaQuery(theme.breakpoints.only('xs'));

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const acceptedRef = useRef(false);
  const onCodeRef = useRef(onCode);
  const [manualCode, setManualCode] = useState('');

  onCodeRef.current = onCode;

  const stopCameraForElement = useCallback((el: HTMLVideoElement) => {
    const cleanup = cleanupRegistry.get(el);
    cleanup?.();
    cleanupRegistry.delete(el);
  }, []);

  const handleClose = useCallback(() => {
    if (videoRef.current) stopCameraForElement(videoRef.current);
    onClose();
  }, [onClose, stopCameraForElement]);

  const acceptCode = useCallback(
    (raw: string) => {
      const code = normalizeProductBarcode(raw);
      if (!isLookupBarcode(code)) {
        toast.error(t('products.lookupBarcodeInvalid'));
        return;
      }
      if (acceptedRef.current) return;
      acceptedRef.current = true;
      if (videoRef.current) stopCameraForElement(videoRef.current);
      onCodeRef.current(code);
    },
    [stopCameraForElement, t]
  );

  useEffect(() => {
    if (open) {
      acceptedRef.current = false;
      setManualCode('');
      return undefined;
    }
    if (videoRef.current) stopCameraForElement(videoRef.current);
    return undefined;
  }, [open, stopCameraForElement]);

  const handleVideoRef = useCallback(
    (el: HTMLVideoElement | null) => {
      const prev = videoRef.current;
      videoRef.current = el;
      if (prev && prev !== el) stopCameraForElement(prev);
      if (!el || !open) return;

      const stop = attachBarcodeCameraScan(el, {
        isPaused: () => acceptedRef.current,
        onCode: (code) => acceptCode(code),
        onIdle: () => undefined,
        onError: (error) => {
          toast.error(
            t(
              resolvePosCameraErrorKey(error, {
                isSecureContext: window.isSecureContext,
              })
            )
          );
        },
      });
      cleanupRegistry.set(el, stop);
    },
    [acceptCode, open, stopCameraForElement, t]
  );

  return (
    <Dialog
      fullScreen={isXs}
      maxWidth="sm"
      fullWidth
      open={open}
      onClose={handleClose}
      PaperProps={{ sx: { display: 'flex', flexDirection: 'column' } }}
    >
      <DialogTitle sx={{ pb: 1 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Typography variant="h6">{t('products.scanTitle')}</Typography>
          <IconButton onClick={handleClose}>
            <Iconify icon="mingcute:close-line" />
          </IconButton>
        </Stack>
        <Typography variant="body2" color="text.secondary" mt={0.5}>
          {t('products.scanHint')}
        </Typography>
      </DialogTitle>

      <DialogContent dividers sx={{ p: 0 }}>
        <Box sx={{ position: 'relative', width: '100%', bgcolor: 'black', aspectRatio: '16/9' }}>
          <Box
            component="video"
            ref={handleVideoRef}
            playsInline
            muted
            autoPlay
            sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        </Box>

        <Box sx={{ px: 2, py: 2 }}>
          <TextField
            fullWidth
            autoFocus
            placeholder={t('products.scanManualPlaceholder')}
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                acceptCode(manualCode);
              }
            }}
            InputProps={{
              endAdornment: (
                <InputAdornment position="end">
                  <Button
                    variant="contained"
                    disabled={!manualCode.trim()}
                    onClick={() => acceptCode(manualCode)}
                  >
                    {t('products.scanUse')}
                  </Button>
                </InputAdornment>
              ),
            }}
          />
        </Box>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/inventory/product/product-barcode-scan-dialog.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/inventory/product/product-barcode-scan-dialog.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: zero errors and zero warnings

---

### Task 5: Wire ProductForm

**Files:**
- Modify: `src/sections/inventory/product/product-form.tsx`

**Interfaces:**
- Consumes:
  - `ProductBarcodeScanDialog`
  - `resolveLookupCategory`
  - existing `handleLookupBarcode` helpers
- Produces: top + EAN buttons open the dialog; valid scan runs lookup and category fallback

- [ ] **Step 1: Add imports and dialog state**

In `product-form.tsx` add:

```ts
import { resolveLookupCategory } from './product-category-fallback';
import { ProductBarcodeScanDialog } from './product-barcode-scan-dialog';
```

Inside `ProductForm`, after existing lookup state:

```ts
  const scanDialog = useBoolean();
```

`useBoolean` is already imported.

- [ ] **Step 2: Change lookup so it can take a scanned code**

Replace `handleLookupBarcode` with:

```ts
  const lookupBarcode = async (raw: string) => {
    const ean = normalizeProductBarcode(raw);
    if (!isLookupBarcode(ean)) {
      toast.error(t('products.lookupBarcodeInvalid'));
      return;
    }

    setLookupLoading(true);
    try {
      const found = await lookupOpenFoodFactsProduct(ean);
      setValue('ean', ean, { shouldDirty: true });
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

      if (patch.name !== undefined) {
        setValue('name', patch.name, { shouldDirty: true, shouldValidate: true });
      }
      if (patch.sku !== undefined) {
        setValue('sku', patch.sku, { shouldDirty: true, shouldValidate: true });
      }
      if (patch.description !== undefined) {
        setValue('description', patch.description, { shouldDirty: true, shouldValidate: true });
      }
      if (patch.imageUrl !== undefined) {
        setValue('imageUrl', patch.imageUrl, { shouldDirty: true, shouldValidate: true });
      }

      const nextCategory = resolveLookupCategory({
        currentCategory: getValues('category'),
        options: categoryOptions,
        isEdit: Boolean(currentProduct),
        savedCategory: currentProduct?.category,
      });
      if (nextCategory) {
        setValue('category', nextCategory, { shouldDirty: true, shouldValidate: true });
      }

      toast.success(t('products.lookupBarcodeSuccess'));
    } catch (error) {
      console.error(error);
      toast.error(t('products.lookupBarcodeError'));
    } finally {
      setLookupLoading(false);
    }
  };

  const handleLookupBarcode = () => {
    scanDialog.onTrue();
  };

  const handleScannedCode = (code: string) => {
    scanDialog.onFalse();
    lookupBarcode(code);
  };
```

Not-found and network errors keep EAN filled and leave category unchanged.

- [ ] **Step 3: Add the top button, keep the EAN button, mount the dialog**

At the start of the form `Stack`, before `{renderDetails}`:

```tsx
          <Stack direction="row" justifyContent="flex-end">
            <LoadingButton
              variant="outlined"
              loading={lookupLoading}
              onClick={handleLookupBarcode}
            >
              {t('products.lookupBarcode')}
            </LoadingButton>
          </Stack>
```

Keep the existing EAN `LoadingButton` `onClick={handleLookupBarcode}`.

After the closing `</Form>` fragment content, add:

```tsx
      <ProductBarcodeScanDialog
        open={scanDialog.value}
        onClose={scanDialog.onFalse}
        onCode={handleScannedCode}
      />
```

Place it next to the other dialogs already rendered by `ProductForm`.

- [ ] **Step 4: Lint and typecheck**

Run:

```bash
./node_modules/.bin/eslint --fix src/sections/inventory/product/product-form.tsx src/sections/inventory/product/product-barcode-scan-dialog.tsx
./node_modules/.bin/eslint --max-warnings=0 src/sections/inventory/product/product-form.tsx src/sections/inventory/product/product-barcode-scan-dialog.tsx
./node_modules/.bin/tsc --noEmit
```

Expected: zero errors and zero warnings

---

### Task 6: Final verification

**Files:**
- Test: `src/sections/inventory/product/product-category-fallback.test.ts`
- Test: `src/api/open-food-facts.test.ts`
- Test: `src/sections/pos/pos-camera-access.test.ts`

- [ ] **Step 1: Run unit tests**

Run:

```bash
./node_modules/.bin/vitest run src/sections/inventory/product/product-category-fallback.test.ts src/api/open-food-facts.test.ts src/sections/pos/pos-camera-access.test.ts
```

Expected: all listed tests PASS

- [ ] **Step 2: Run full Vitest**

Run: `./node_modules/.bin/vitest run`

Expected: all project tests PASS

- [ ] **Step 3: Manual create**

Open `http://localhost:8080/dashboard/products/create`.

1. Top **Buscar pelo código** opens the scanner.
2. Close it. EAN button opens the same scanner.
3. Type `123` and **Usar**: toast invalid, dialog stays open.
4. Type `7891000248768` and **Usar**: dialog closes, KitKat fills empty fields, category becomes **Outros**.
5. Do not click save unless you intend to create a product.

- [ ] **Step 4: Manual edit**

Open an existing product with a saved category, for example Coca-Cola.

1. Scan or type a valid code.
2. Saved category stays.
3. Reload without saving: lookup did not persist.

- [ ] **Step 5: POS regression**

Open `/dashboard/pos`, click **Escanear**, confirm camera preview still starts on localhost and the cart list is still there.
