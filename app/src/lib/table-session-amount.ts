import { computeTableSessionTotals } from '@erp/core';

// ----------------------------------------------------------------------

/** CRM table close defaults the 10% service fee on. */
export const DEFAULT_WAITER_INCLUDE_SERVICE_FEE = true;

type OpenSessionAmount = {
  subtotal: number;
  total: number;
  remainingSubtotal?: number;
};

function openSessionBaseAmount(session: OpenSessionAmount): number {
  if (typeof session.remainingSubtotal === 'number') {
    return session.remainingSubtotal;
  }
  const subtotal = Number(session.subtotal || 0);
  if (subtotal > 0) return subtotal;
  return Number(session.total || 0);
}

/** Waiter-facing amount for an open comanda, including the default 10% fee. */
export function openSessionChargeAmount(
  session: OpenSessionAmount,
  includeServiceFee = DEFAULT_WAITER_INCLUDE_SERVICE_FEE
): number {
  return computeTableSessionTotals({
    includeServiceFee,
    orderTotals: [openSessionBaseAmount(session)],
  }).total;
}

/** Waiter-facing table total: sum of open comandas, each with the default 10% fee. */
export function sumTableOpenCharge(
  sessions: OpenSessionAmount[],
  includeServiceFee = DEFAULT_WAITER_INCLUDE_SERVICE_FEE
): number {
  return sessions.reduce(
    (acc, session) => acc + openSessionChargeAmount(session, includeServiceFee),
    0
  );
}
