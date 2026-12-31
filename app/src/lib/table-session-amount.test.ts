import { describe, expect, it } from 'vitest';

import {
  DEFAULT_WAITER_INCLUDE_SERVICE_FEE,
  openSessionChargeAmount,
  sumTableOpenCharge,
} from './table-session-amount';

describe('DEFAULT_WAITER_INCLUDE_SERVICE_FEE', () => {
  it('defaults waiter close and display to the CRM 10% fee', () => {
    expect(DEFAULT_WAITER_INCLUDE_SERVICE_FEE).toBe(true);
  });
});

describe('openSessionChargeAmount', () => {
  it('adds 10% to the open session subtotal by default', () => {
    expect(openSessionChargeAmount({ subtotal: 26.5, total: 26.5 })).toBe(29.15);
  });

  it('falls back to total when subtotal is missing', () => {
    expect(openSessionChargeAmount({ subtotal: 0, total: 47.7 })).toBe(52.47);
  });
});

describe('sumTableOpenCharge', () => {
  it('sums each open comanda with 10% for the tables screen', () => {
    expect(
      sumTableOpenCharge([
        { subtotal: 26.5, total: 26.5 },
        { subtotal: 47.7, total: 47.7 },
      ])
    ).toBe(81.62);
  });
});
