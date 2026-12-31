import { afterEach, describe, expect, it } from 'vitest';

import {
  bindPosCustomerSession,
  getPosCustomerSession,
  unbindPosCustomerSession,
} from './pos-customer-session';

const SESSION = {
  name: 'Ana',
  onSave: () => {},
  phone: '11999999999',
};

afterEach(() => {
  unbindPosCustomerSession();
});

describe('pos customer session', () => {
  it('starts empty', () => {
    expect(getPosCustomerSession()).toBeNull();
  });

  it('returns the bound session', () => {
    bindPosCustomerSession(SESSION);
    expect(getPosCustomerSession()?.name).toBe('Ana');
  });

  it('clears the session on unbind', () => {
    bindPosCustomerSession(SESSION);
    unbindPosCustomerSession();
    expect(getPosCustomerSession()).toBeNull();
  });
});
