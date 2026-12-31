/**
 * app/src/api/cash.ts
 *
 * listCashSessions, live subscribeCashSessions, and a hasOpenCash helper
 * wrapping @erp/core hasOpenCashSession.
 */

import type { Unsubscribe } from 'firebase/firestore';

import { getDocs, onSnapshot } from 'firebase/firestore';

import { hasOpenCashSession } from '@erp/core';

import { saveReadCache } from '@/lib/read-cache';

import { enterpriseCollection } from './paths';

// ----------------------------------------------------------------------

/** Minimal cash session shape needed by the waiter app. */
export type CashSessionSummary = {
  id: string;
  status: string;
  openedAt: string;
};

const CACHE_KEY = 'cashSessions';

function mapCashSession(id: string, data: Record<string, unknown>): CashSessionSummary {
  return {
    id,
    status: String(data.status ?? ''),
    openedAt: String(data.openedAt ?? ''),
  };
}

// ----------------------------------------------------------------------

/**
 * Fetch all cash sessions for the enterprise (at least id, status, openedAt).
 */
export async function listCashSessions(enterpriseId: string): Promise<CashSessionSummary[]> {
  const snap = await getDocs(enterpriseCollection(enterpriseId, 'cashSessions'));
  return snap.docs.map((d) => mapCashSession(d.id, d.data() as Record<string, unknown>));
}

/**
 * Live subscription so banner and checkout update when ERP opens/closes cash.
 */
export function subscribeCashSessions(
  enterpriseId: string,
  cb: (rows: CashSessionSummary[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const col = enterpriseCollection(enterpriseId, 'cashSessions');
  return onSnapshot(
    col,
    (snap) => {
      const rows = snap.docs.map((d) => mapCashSession(d.id, d.data() as Record<string, unknown>));
      void saveReadCache(enterpriseId, CACHE_KEY, rows);
      cb(rows);
    },
    (error) => {
      onError?.(error);
    }
  );
}

/**
 * Returns true when at least one session in the list is open.
 * Delegates to hasOpenCashSession from @erp/core for single-source-of-truth.
 */
export function checkHasOpenCashSession(sessions: CashSessionSummary[]): boolean {
  return hasOpenCashSession(sessions);
}
