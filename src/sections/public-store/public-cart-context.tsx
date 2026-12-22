import type { ReactNode } from 'react';
import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';
import type { SelectedProductComplement } from 'src/sections/inventory/product/complement-rules';

import { useLocation } from 'react-router-dom';
import { useRef, useMemo, useState, useEffect, useContext, useCallback, createContext } from 'react';

import { buildCartLineKey } from 'src/sections/inventory/product/complement-rules';

// ----------------------------------------------------------------------

function resolveCartStorageKey(pathname: string): string | null {
  const match = pathname.match(/^\/p\/([^/]+)(?:\/mesa\/([^/]+))?/);
  if (!match) return null;
  const slug = decodeURIComponent(match[1]);
  const tableCode = match[2] ? decodeURIComponent(match[2]) : '';
  return tableCode ? `onlineStore:cart:v1:${slug}:mesa:${tableCode}` : `onlineStore:cart:v1:${slug}`;
}

function readCartLinesFromStorage(storageKey: string | null): PublicCartLine[] {
  if (!storageKey || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as PublicCartLine[]).filter((l) => l && l.productId && l.qty > 0).map(normalizePublicCartLine);
  } catch {
    return [];
  }
}

function writeCartLinesToStorage(storageKey: string | null, lines: PublicCartLine[]): void {
  if (!storageKey || typeof window === 'undefined') return;
  try {
    if (lines.length === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(lines));
    }
  } catch {
    // ignore quota/private storage errors
  }
}

export type PublicCartLine = {
  lineKey?: string;
  productId: string;
  name: string;
  baseUnitPrice?: number;
  unitPrice: number;
  qty: number;
  imageUrl?: string;
  complements?: SelectedProductComplement[];
  notes?: string;
};

type PublicCartContextValue = {
  lines: PublicCartLine[];
  addLine: (
    product: PublicStorefrontProduct,
    qty: number,
    notes?: string,
    complements?: SelectedProductComplement[]
  ) => void;
  replaceLines: (nextLines: PublicCartLine[]) => void;
  updateQty: (lineKeyOrProductId: string, qty: number) => void;
  updateLine: (
    lineKeyOrProductId: string,
    qty: number,
    notes?: string,
    complements?: SelectedProductComplement[]
  ) => void;
  removeLine: (lineKeyOrProductId: string) => void;
  clear: () => void;
  itemCount: number;
  subtotal: number;
};

const PublicCartContext = createContext<PublicCartContextValue | null>(null);

function sanitizeComplements(
  complements?: SelectedProductComplement[]
): SelectedProductComplement[] | undefined {
  if (!complements || complements.length === 0) return undefined;
  const active = complements.filter((c) => c.qty > 0);
  return active.length > 0 ? active : undefined;
}

function sumComplementsUnitPrice(complements?: SelectedProductComplement[]): number {
  if (!complements || complements.length === 0) return 0;
  return complements.reduce((acc, c) => acc + c.unitPrice * c.qty, 0);
}

export function normalizePublicCartLine(line: PublicCartLine): PublicCartLine {
  const activeComplements = sanitizeComplements(line.complements);
  const trimmedNotes = line.notes?.trim() || undefined;
  const baseUnitPrice =
    typeof line.baseUnitPrice === 'number' && Number.isFinite(line.baseUnitPrice)
      ? line.baseUnitPrice
      : line.unitPrice;
  const complementsSum = sumComplementsUnitPrice(activeComplements);
  const unitPrice =
    line.baseUnitPrice !== undefined
      ? Math.round((baseUnitPrice + complementsSum) * 100) / 100
      : line.unitPrice;
  const lineKey =
    line.lineKey || buildCartLineKey(line.productId, activeComplements, trimmedNotes);

  return {
    ...line,
    lineKey,
    baseUnitPrice,
    unitPrice,
    complements: activeComplements,
    notes: trimmedNotes,
  };
}

export function PublicCartProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const storageKey = useMemo(() => resolveCartStorageKey(pathname), [pathname]);
  const activeKeyRef = useRef<string | null>(storageKey);

  const [lines, setLines] = useState<PublicCartLine[]>(() => readCartLinesFromStorage(storageKey));

  useEffect(() => {
    if (activeKeyRef.current !== storageKey) {
      activeKeyRef.current = storageKey;
      setLines(readCartLinesFromStorage(storageKey));
    }
  }, [storageKey]);

  useEffect(() => {
    if (activeKeyRef.current === storageKey) {
      writeCartLinesToStorage(storageKey, lines);
    }
  }, [lines, storageKey]);

  const addLine = useCallback(
    (
      product: PublicStorefrontProduct,
      qty: number,
      notes?: string,
      complements?: SelectedProductComplement[]
    ) => {
      const activeComplements = sanitizeComplements(complements);
      const trimmedNotes = notes?.trim() || undefined;
      const complementsSum = sumComplementsUnitPrice(activeComplements);
      const baseUnitPrice = product.salePrice;
      const unitPrice = Math.round((baseUnitPrice + complementsSum) * 100) / 100;
      const lineKey = buildCartLineKey(product.id, activeComplements, trimmedNotes);

      setLines((prev) => {
        const existing = prev.find((l) => l.lineKey === lineKey);
        if (existing) {
          return prev.map((l) => (l.lineKey === lineKey ? { ...l, qty: l.qty + qty } : l));
        }
        return [
          ...prev,
          {
            lineKey,
            productId: product.id,
            name: product.name,
            baseUnitPrice,
            unitPrice,
            qty,
            imageUrl: product.imageUrl,
            complements: activeComplements,
            notes: trimmedNotes,
          },
        ];
      });
    },
    []
  );

  const updateQty = useCallback((lineKeyOrProductId: string, qty: number) => {
    setLines((prev) => {
      const hasExactLineKey = prev.some((l) => l.lineKey === lineKeyOrProductId);
      const matches = (l: PublicCartLine) =>
        hasExactLineKey
          ? l.lineKey === lineKeyOrProductId
          : l.lineKey === lineKeyOrProductId || l.productId === lineKeyOrProductId;

      return prev.map((l) => (matches(l) ? { ...l, qty } : l)).filter((l) => l.qty > 0);
    });
  }, []);

  const updateLine = useCallback(
    (
      lineKeyOrProductId: string,
      qty: number,
      notes?: string,
      complements?: SelectedProductComplement[]
    ) => {
      setLines((prev) => {
        const hasExactLineKey = prev.some((l) => l.lineKey === lineKeyOrProductId);
        const matches = (l: PublicCartLine) =>
          hasExactLineKey
            ? l.lineKey === lineKeyOrProductId
            : l.lineKey === lineKeyOrProductId || l.productId === lineKeyOrProductId;

        const updated: PublicCartLine[] = [];

        prev.forEach((l) => {
          if (!matches(l)) {
            updated.push(l);
            return;
          }

          if (qty <= 0) return;

          const nextComplements =
            complements !== undefined ? sanitizeComplements(complements) : l.complements;
          const nextNotes = notes?.trim() || undefined;
          const baseUnitPrice =
            typeof l.baseUnitPrice === 'number' && Number.isFinite(l.baseUnitPrice)
              ? l.baseUnitPrice
              : l.unitPrice;
          const complementsSum = sumComplementsUnitPrice(nextComplements);
          const unitPrice = Math.round((baseUnitPrice + complementsSum) * 100) / 100;
          const nextLineKey = buildCartLineKey(l.productId, nextComplements, nextNotes);

          const duplicateIdx = updated.findIndex((item) => item.lineKey === nextLineKey);
          if (duplicateIdx >= 0) {
            updated[duplicateIdx] = {
              ...updated[duplicateIdx],
              qty: updated[duplicateIdx].qty + qty,
            };
          } else {
            updated.push({
              ...l,
              lineKey: nextLineKey,
              baseUnitPrice,
              unitPrice,
              qty,
              complements: nextComplements,
              notes: nextNotes,
            });
          }
        });

        return updated.filter((l) => l.qty > 0);
      });
    },
    []
  );

  const removeLine = useCallback((lineKeyOrProductId: string) => {
    setLines((prev) => {
      const hasExactLineKey = prev.some((l) => l.lineKey === lineKeyOrProductId);
      const matches = (l: PublicCartLine) =>
        hasExactLineKey
          ? l.lineKey === lineKeyOrProductId
          : l.lineKey === lineKeyOrProductId || l.productId === lineKeyOrProductId;

      return prev.filter((l) => !matches(l));
    });
  }, []);

  const replaceLines = useCallback((nextLines: PublicCartLine[]) => {
    setLines(nextLines.filter((l) => l.qty > 0).map(normalizePublicCartLine));
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const value = useMemo(() => {
    const subtotal = Math.round(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0) * 100) / 100;
    const itemCount = lines.reduce((s, l) => s + l.qty, 0);
    return {
      lines,
      addLine,
      replaceLines,
      updateQty,
      updateLine,
      removeLine,
      clear,
      itemCount,
      subtotal,
    };
  }, [lines, addLine, replaceLines, updateQty, updateLine, removeLine, clear]);

  return <PublicCartContext.Provider value={value}>{children}</PublicCartContext.Provider>;
}

export function usePublicCart() {
  const ctx = useContext(PublicCartContext);
  if (!ctx) throw new Error('usePublicCart must be used within PublicCartProvider');
  return ctx;
}
