import { it, expect, describe } from 'vitest';

import {
  detectPrinterApis,
  resolvePrinterFallbackMessage,
} from './printer-capabilities';

describe('detectPrinterApis', () => {
  it('reports missing Serial and Bluetooth APIs', () => {
    expect(
      detectPrinterApis({
        isSecureContext: true,
        serial: undefined,
        bluetooth: undefined,
      })
    ).toEqual({
      serial: false,
      bluetooth: false,
      driver: true,
      secureContext: true,
    });
  });

  it('disables hardware APIs outside a secure context', () => {
    expect(
      detectPrinterApis({
        isSecureContext: false,
        serial: {},
        bluetooth: {},
      })
    ).toEqual({
      serial: false,
      bluetooth: false,
      driver: true,
      secureContext: false,
    });
  });

  it('enables Serial and Bluetooth when present on HTTPS/localhost', () => {
    expect(
      detectPrinterApis({
        isSecureContext: true,
        serial: {},
        bluetooth: {},
      })
    ).toEqual({
      serial: true,
      bluetooth: true,
      driver: true,
      secureContext: true,
    });
  });
});

describe('resolvePrinterFallbackMessage', () => {
  it('explains Chrome/Edge requirement for USB serial', () => {
    expect(resolvePrinterFallbackMessage('serial', { serial: false, bluetooth: true })).toContain(
      'Chrome'
    );
  });

  it('explains Bluetooth unavailability', () => {
    expect(resolvePrinterFallbackMessage('bluetooth', { serial: true, bluetooth: false })).toContain(
      'Bluetooth'
    );
  });
});
