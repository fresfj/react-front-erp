import { roundMoney, computeTableSessionTotals } from './money';

export type TableSplitMode = 'full' | 'items' | 'people' | 'custom';

export type SliceCharge = {
  sliceSubtotal: number;
  serviceFeeAmount: number;
  chargeAmount: number;
};

export function tableItemKey(orderId: string, index: number): string {
  return `${orderId}:${index}`;
}

export function nextPeopleShare(remainingSubtotal: number, unpaidShares: number): number {
  const shares = Math.max(1, Math.floor(unpaidShares));
  const cents = Math.round(roundMoney(remainingSubtotal) * 100);
  if (shares === 1) return roundMoney(cents / 100);
  return roundMoney(Math.floor(cents / shares) / 100);
}

export function sessionRemainingCharge(
  remainingSubtotal: number,
  includeServiceFee: boolean
): number {
  return computeTableSessionTotals({
    orderTotals: [remainingSubtotal],
    includeServiceFee,
  }).total;
}

export function allocateCustomPayment(input: {
  customAmount: number;
  remainingSubtotal: number;
  includeServiceFee: boolean;
}): SliceCharge | null {
  const chargeAmount = roundMoney(input.customAmount);
  const maxCharge = sessionRemainingCharge(input.remainingSubtotal, input.includeServiceFee);
  if (!(chargeAmount > 0) || chargeAmount - maxCharge > 0.001) return null;
  if (!input.includeServiceFee) {
    if (chargeAmount - input.remainingSubtotal > 0.001) return null;
    return { sliceSubtotal: chargeAmount, serviceFeeAmount: 0, chargeAmount };
  }
  const sliceSubtotal = Math.min(input.remainingSubtotal, roundMoney(chargeAmount / 1.1));
  return {
    sliceSubtotal,
    serviceFeeAmount: roundMoney(chargeAmount - sliceSubtotal),
    chargeAmount,
  };
}

export function computeSliceCharge(input: {
  mode: TableSplitMode;
  remainingSubtotal: number;
  includeServiceFee: boolean;
  selectedItemSubtotal?: number;
  unpaidPeopleShares?: number;
  customAmount?: number;
}): SliceCharge | null {
  const remaining = roundMoney(input.remainingSubtotal);
  if (remaining <= 0) return null;

  if (input.mode === 'full') {
    const totals = computeTableSessionTotals({
      orderTotals: [remaining],
      includeServiceFee: input.includeServiceFee,
    });
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  if (input.mode === 'items') {
    const sliceSubtotal = roundMoney(input.selectedItemSubtotal || 0);
    if (sliceSubtotal <= 0 || sliceSubtotal - remaining > 0.001) return null;
    const totals = computeTableSessionTotals({
      orderTotals: [sliceSubtotal],
      includeServiceFee: input.includeServiceFee,
    });
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  if (input.mode === 'people') {
    const unpaid = Math.floor(input.unpaidPeopleShares || 0);
    if (unpaid < 1) return null;
    const sliceSubtotal = nextPeopleShare(remaining, unpaid);
    const totals = computeTableSessionTotals({
      orderTotals: [sliceSubtotal],
      includeServiceFee: input.includeServiceFee,
    });
    return {
      sliceSubtotal: totals.subtotal,
      serviceFeeAmount: totals.serviceFeeAmount,
      chargeAmount: totals.total,
    };
  }

  return allocateCustomPayment({
    customAmount: Number(input.customAmount || 0),
    remainingSubtotal: remaining,
    includeServiceFee: input.includeServiceFee,
  });
}
