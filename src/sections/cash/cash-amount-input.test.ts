import { it, expect, describe } from 'vitest';

import { parseCashAmountInput, sanitizeCashAmountInput } from './cash-amount-input';

describe('parseCashAmountInput', () => {
  it('parses Brazilian comma decimals such as 186,54', () => {
    expect(parseCashAmountInput('186,54')).toBe(186.54);
  });

  it('parses period decimals such as 186.54', () => {
    expect(parseCashAmountInput('186.54')).toBe(186.54);
  });

  it('parses Brazilian thousands plus comma decimals', () => {
    expect(parseCashAmountInput('1.234,56')).toBe(1234.56);
  });

  it('returns 0 for empty or invalid input', () => {
    expect(parseCashAmountInput('')).toBe(0);
    expect(parseCashAmountInput('abc')).toBe(0);
  });
});

describe('sanitizeCashAmountInput', () => {
  it('keeps digits and a Brazilian comma while typing', () => {
    expect(sanitizeCashAmountInput('186,54')).toBe('186,54');
    expect(sanitizeCashAmountInput('186,')).toBe('186,');
  });

  it('strips letters and extra separators', () => {
    expect(sanitizeCashAmountInput('R$ 186,54')).toBe('186,54');
    expect(sanitizeCashAmountInput('18a6,,54')).toBe('186,54');
  });
});
