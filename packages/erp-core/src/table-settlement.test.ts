import { describe, expect, it } from 'vitest';

import {
  allocateCustomPayment,
  computeSliceCharge,
  nextPeopleShare,
  sessionRemainingCharge,
  tableItemKey,
} from './table-settlement';

describe('tableItemKey', () => {
  it('joins order id and index', () => {
    expect(tableItemKey('ord-1', 2)).toBe('ord-1:2');
  });
});

describe('nextPeopleShare', () => {
  it('splits 10.00 into 3.33 then 3.33 then 3.34', () => {
    const first = nextPeopleShare(10, 3);
    const second = nextPeopleShare(10 - first, 2);
    const third = nextPeopleShare(10 - first - second, 1);
    expect(first).toBe(3.33);
    expect(second).toBe(3.33);
    expect(third).toBe(3.34);
  });
});

describe('allocateCustomPayment', () => {
  it('keeps typed amount as charge without fee', () => {
    expect(
      allocateCustomPayment({ customAmount: 4, remainingSubtotal: 10, includeServiceFee: false })
    ).toEqual({ sliceSubtotal: 4, serviceFeeAmount: 0, chargeAmount: 4 });
  });

  it('splits typed amount into subtotal and fee when toggle is on', () => {
    expect(
      allocateCustomPayment({ customAmount: 5.5, remainingSubtotal: 10, includeServiceFee: true })
    ).toEqual({ sliceSubtotal: 5, serviceFeeAmount: 0.5, chargeAmount: 5.5 });
  });

  it('rejects amount above remaining charge', () => {
    expect(
      allocateCustomPayment({ customAmount: 12, remainingSubtotal: 10, includeServiceFee: true })
    ).toBeNull();
  });
});

describe('computeSliceCharge', () => {
  it('charges remaining plus 10 percent on full', () => {
    expect(
      computeSliceCharge({ mode: 'full', remainingSubtotal: 10, includeServiceFee: true })
    ).toEqual({ sliceSubtotal: 10, serviceFeeAmount: 1, chargeAmount: 11 });
  });

  it('rejects items subtotal above remaining', () => {
    expect(
      computeSliceCharge({
        mode: 'items',
        remainingSubtotal: 5,
        includeServiceFee: false,
        selectedItemSubtotal: 8,
      })
    ).toBeNull();
  });
});

describe('sessionRemainingCharge', () => {
  it('adds fee on remaining subtotal', () => {
    expect(sessionRemainingCharge(10, true)).toBe(11);
  });
});
