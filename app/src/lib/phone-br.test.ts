import { describe, expect, it } from 'vitest';

import { formatPhoneBr, isCompletePhoneBr } from './phone-br';

describe('phone-br', () => {
  it('masks like the CRM', () => {
    expect(formatPhoneBr('91988887777')).toBe('(91) 98888-7777');
    expect(formatPhoneBr('9188887777')).toBe('(91) 8888-7777');
    expect(isCompletePhoneBr('(91) 98888-7777')).toBe(true);
    expect(isCompletePhoneBr('1199')).toBe(false);
  });
});
