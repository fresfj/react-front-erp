import { describe, expect, it } from 'vitest';

import { computeTableSessionTotals, roundMoney } from './money';

describe('roundMoney', () => {
  it('rounds to cents', () => {
    expect(roundMoney(10.126)).toBe(10.13);
  });
});

describe('computeTableSessionTotals', () => {
  it('sums orders without fee', () => {
    expect(computeTableSessionTotals({ orderTotals: [10, 5.5], includeServiceFee: false })).toEqual({
      subtotal: 15.5,
      serviceFeePercent: 0,
      serviceFeeAmount: 0,
      total: 15.5,
    });
  });

  it('adds 10 percent when requested', () => {
    expect(computeTableSessionTotals({ orderTotals: [100], includeServiceFee: true })).toEqual({
      subtotal: 100,
      serviceFeePercent: 10,
      serviceFeeAmount: 10,
      total: 110,
    });
  });
});