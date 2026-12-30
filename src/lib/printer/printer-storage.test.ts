import { it, expect, describe } from 'vitest';

import {
  DEFAULT_PRINTER,
  readPrinterSettings,
  writePrinterSettings,
  type PrinterSettings,
} from './printer-storage';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe('printer storage', () => {
  it('returns the installed driver as default', () => {
    const storage = createMemoryStorage();
    expect(readPrinterSettings(storage)).toEqual(DEFAULT_PRINTER);
  });

  it('round-trips a serial printer selection', () => {
    const storage = createMemoryStorage();
    const next: PrinterSettings = {
      kind: 'serial',
      name: 'Impressora USB',
      verifiedAt: '2026-12-29T00:00:00.000Z',
    };
    writePrinterSettings(next, storage);
    expect(readPrinterSettings(storage)).toEqual(next);
  });

  it('falls back to default when JSON is invalid', () => {
    const storage = createMemoryStorage({ 'erp.printer.settings': '{bad' });
    expect(readPrinterSettings(storage)).toEqual(DEFAULT_PRINTER);
  });
});
