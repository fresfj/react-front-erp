import { describe, expect, it } from 'vitest';

import { hasOpenCashSession } from './cash';

describe('hasOpenCashSession', () => {
  it('is true when any session is open', () => {
    expect(hasOpenCashSession([{ status: 'closed' }, { status: 'open' }])).toBe(true);
  });

  it('is false when none are open', () => {
    expect(hasOpenCashSession([{ status: 'closed' }])).toBe(false);
    expect(hasOpenCashSession([])).toBe(false);
  });
});