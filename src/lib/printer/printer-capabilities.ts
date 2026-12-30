export type PrinterApiEnv = {
  isSecureContext: boolean;
  serial?: unknown;
  bluetooth?: unknown;
};

export type PrinterApiSupport = {
  serial: boolean;
  bluetooth: boolean;
  driver: boolean;
  secureContext: boolean;
};

export function detectPrinterApis(env: PrinterApiEnv): PrinterApiSupport {
  const secureContext = Boolean(env.isSecureContext);
  return {
    serial: secureContext && Boolean(env.serial),
    bluetooth: secureContext && Boolean(env.bluetooth),
    driver: true,
    secureContext,
  };
}

export function detectPrinterApisFromWindow(): PrinterApiSupport {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return detectPrinterApis({ isSecureContext: false });
  }

  return detectPrinterApis({
    isSecureContext: window.isSecureContext,
    serial: navigator.serial,
    bluetooth: navigator.bluetooth,
  });
}

export function resolvePrinterFallbackMessage(
  kind: 'serial' | 'bluetooth' | 'driver',
  support: Pick<PrinterApiSupport, 'serial' | 'bluetooth'>
): string {
  if (kind === 'serial' && !support.serial) {
    return 'Este navegador não suporta USB/COM. Use Chrome ou Edge em HTTPS/localhost, ou a impressora instalada.';
  }
  if (kind === 'bluetooth' && !support.bluetooth) {
    return 'Este navegador não suporta Bluetooth (BLE). Use Chrome ou Edge em HTTPS/localhost, ou a impressora instalada.';
  }
  return '';
}

export function isUserCancelledHardwarePrompt(error: unknown): boolean {
  const name =
    error && typeof error === 'object' && 'name' in error
      ? String((error as { name?: unknown }).name)
      : '';
  return name === 'NotFoundError' || name === 'AbortError' || name === 'NotAllowedError';
}
