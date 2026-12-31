import { afterEach, describe, expect, it } from 'vitest';

import {
  bindPosScanSession,
  getPosScanSession,
  unbindPosScanSession,
} from './pos-scan-session';

const SESSION = {
  onClear: () => {},
  onCode: () => {},
  onDecrease: () => {},
  onIncrease: () => {},
  rows: [{ key: 'p1', productName: 'Açaí', qty: 1, unitPrice: 12 }],
};

afterEach(() => {
  unbindPosScanSession();
});

describe('pos scan session', () => {
  it('starts empty', () => {
    expect(getPosScanSession()).toBeNull();
  });

  it('returns the bound session', () => {
    bindPosScanSession(SESSION);
    expect(getPosScanSession()?.rows).toEqual(SESSION.rows);
  });

  it('clears the session on unbind', () => {
    bindPosScanSession(SESSION);
    unbindPosScanSession();
    expect(getPosScanSession()).toBeNull();
  });
});
