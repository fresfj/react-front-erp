/**
 * Live cash-open flag for banner, table actions, and PDV checkout.
 * Fail closed while unknown or when the snapshot errors with no cache.
 */

import { useEffect, useState } from 'react';

import { checkHasOpenCashSession, subscribeCashSessions } from '@/api/cash';
import type { CashSessionSummary } from '@/api/cash';
import { loadReadCache } from '@/lib/read-cache';

const CACHE_KEY = 'cashSessions';

export function useCashClosed(enterpriseId: string | null): boolean {
  const [cashClosed, setCashClosed] = useState(true);

  useEffect(() => {
    if (!enterpriseId) {
      setCashClosed(true);
      return undefined;
    }

    let cancelled = false;

    loadReadCache<CashSessionSummary[]>(enterpriseId, CACHE_KEY)
      .then((cached) => {
        if (cancelled || cached == null) return;
        setCashClosed(!checkHasOpenCashSession(cached));
      })
      .catch(() => {});

    const unsub = subscribeCashSessions(
      enterpriseId,
      (sessions) => {
        if (!cancelled) setCashClosed(!checkHasOpenCashSession(sessions));
      },
      () => {
        loadReadCache<CashSessionSummary[]>(enterpriseId, CACHE_KEY)
          .then((cached) => {
            if (cancelled) return;
            if (cached != null) {
              setCashClosed(!checkHasOpenCashSession(cached));
            } else {
              setCashClosed(true);
            }
          })
          .catch(() => {
            if (!cancelled) setCashClosed(true);
          });
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [enterpriseId]);

  return cashClosed;
}
