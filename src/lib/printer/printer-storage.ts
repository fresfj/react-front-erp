export const PRINTER_STORAGE_KEY = 'erp.printer.settings';

export type PrinterKind = 'driver' | 'serial' | 'bluetooth';

export type PrinterSettings = {
  kind: PrinterKind;
  name: string;
  bluetoothId?: string;
  verifiedAt?: string;
};

export const DEFAULT_PRINTER: PrinterSettings = {
  kind: 'driver',
  name: 'driver',
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isPrinterKind(value: unknown): value is PrinterKind {
  return value === 'driver' || value === 'serial' || value === 'bluetooth';
}

export function readPrinterSettings(storage?: StorageLike): PrinterSettings {
  const store = resolveStorage(storage);
  if (!store) return DEFAULT_PRINTER;

  try {
    const raw = store.getItem(PRINTER_STORAGE_KEY);
    if (!raw) return DEFAULT_PRINTER;
    const parsed = JSON.parse(raw) as Partial<PrinterSettings>;
    if (!isPrinterKind(parsed.kind) || typeof parsed.name !== 'string' || !parsed.name.trim()) {
      return DEFAULT_PRINTER;
    }
    return {
      kind: parsed.kind,
      name: parsed.name.trim(),
      bluetoothId: typeof parsed.bluetoothId === 'string' ? parsed.bluetoothId : undefined,
      verifiedAt: typeof parsed.verifiedAt === 'string' ? parsed.verifiedAt : undefined,
    };
  } catch {
    return DEFAULT_PRINTER;
  }
}

export function writePrinterSettings(settings: PrinterSettings, storage?: StorageLike): void {
  const store = resolveStorage(storage);
  if (!store) return;
  store.setItem(PRINTER_STORAGE_KEY, JSON.stringify(settings));
}
