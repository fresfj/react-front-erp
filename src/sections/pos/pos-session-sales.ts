import type { Sale } from 'src/api/firestore/sales';
import type { CashSession } from 'src/api/firestore/cash-sessions';

export const POS_SESSION_STRIP_KEY = 'pos.sessionStrip.visible';

type SessionSale = Pick<Sale, 'status' | 'cashSessionId' | 'createdAt' | 'total'> & {
  channel?: Sale['channel'];
};

export function saleBelongsToOpenSession(
  sale: Pick<Sale, 'status' | 'cashSessionId' | 'createdAt'>,
  session: Pick<CashSession, 'id' | 'openedAt'>
): boolean {
  if (sale.status !== 'completed') return false;
  if (sale.cashSessionId === session.id) return true;
  return !sale.cashSessionId && sale.createdAt >= session.openedAt;
}

export function summarizeSessionSales(
  sales: SessionSale[],
  session: Pick<CashSession, 'id' | 'openedAt'> | null
): { count: number; total: number } {
  if (!session) return { count: 0, total: 0 };

  return sales.reduce(
    (acc, sale) => {
      if (!saleBelongsToOpenSession(sale, session)) return acc;
      return { count: acc.count + 1, total: acc.total + Number(sale.total || 0) };
    },
    { count: 0, total: 0 }
  );
}

export function readSessionStripVisible(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(POS_SESSION_STRIP_KEY) === '1';
}

export function writeSessionStripVisible(visible: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(POS_SESSION_STRIP_KEY, visible ? '1' : '0');
}
