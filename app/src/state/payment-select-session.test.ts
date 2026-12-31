import { afterEach, describe, expect, it } from 'vitest';

import {
  bindPaymentSelectSession,
  getPaymentSelectSession,
  unbindPaymentSelectSession,
} from './payment-select-session';

const SESSION = {
  onSelect: () => {},
  selected: 'pix' as const,
};

afterEach(() => {
  unbindPaymentSelectSession();
});

describe('payment select session', () => {
  it('starts empty', () => {
    expect(getPaymentSelectSession()).toBeNull();
  });

  it('returns the bound session', () => {
    bindPaymentSelectSession(SESSION);
    expect(getPaymentSelectSession()?.selected).toBe('pix');
  });

  it('clears the session on unbind', () => {
    bindPaymentSelectSession(SESSION);
    unbindPaymentSelectSession();
    expect(getPaymentSelectSession()).toBeNull();
  });
});
