import { it, expect, describe } from 'vitest';

import { toPhoneInputValue, normalizeCustomerPhone } from '../customers';

// ----------------------------------------------------------------------

describe('customer phone helpers', () => {
  it('normalizes national and country-code numbers to DDD + subscriber', () => {
    expect(normalizeCustomerPhone('(41) 99960-1055')).toBe('41999601055');
    expect(normalizeCustomerPhone('5541999601055')).toBe('41999601055');
    expect(normalizeCustomerPhone('+55 41 99960-1055')).toBe('41999601055');
  });

  it('converts stored national digits to E.164 for Field.Phone', () => {
    expect(toPhoneInputValue('41999601055')).toBe('+5541999601055');
    expect(toPhoneInputValue('+5541999601055')).toBe('+5541999601055');
    expect(toPhoneInputValue('')).toBe('');
  });
});
