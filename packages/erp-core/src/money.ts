export function roundMoney(n: number): number {
  return Math.round(Number(n || 0) * 100) / 100;
}

export function computeTableSessionTotals(input: {
  orderTotals: number[];
  includeServiceFee: boolean;
}): { subtotal: number; serviceFeePercent: number; serviceFeeAmount: number; total: number } {
  const subtotal = roundMoney(input.orderTotals.reduce((acc, value) => acc + Number(value || 0), 0));
  const serviceFeePercent = input.includeServiceFee ? 10 : 0;
  const serviceFeeAmount = input.includeServiceFee ? roundMoney(subtotal * 0.1) : 0;
  return {
    subtotal,
    serviceFeePercent,
    serviceFeeAmount,
    total: roundMoney(subtotal + serviceFeeAmount),
  };
}