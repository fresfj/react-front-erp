/**
 * app/src/api/nfce.ts
 *
 * Firebase Callable wrappers for NFC-e operations.
 * Mirrors the callable names used by web src/api/firestore/nfce.ts.
 * Failure must NOT roll back any sale — always wrap calls in try/catch.
 */

import { httpsCallable } from 'firebase/functions';

import { functions } from '@/lib/firebase';

// ----------------------------------------------------------------------

async function call<TReq extends object, TRes>(name: string, data: TReq): Promise<TRes> {
  const fn = httpsCallable<TReq, TRes>(functions, name);
  const result = await fn(data);
  return result.data;
}

export type IssueSaleNfceResult = {
  nfceNumber: string;
  nfceKey: string;
  nfceProtocol: string;
  nfceIssuedAt: string;
  nfceDanfeUrl?: string;
  nfceQrCodeUrl?: string;
};

/** Attempts to issue the NFC-e now via Cloud Function. */
export function issueSaleNfce(input: {
  enterpriseId: string;
  saleId: string;
}): Promise<IssueSaleNfceResult> {
  return call<typeof input, IssueSaleNfceResult>('issueSaleNfce', input);
}

/** Enqueues the NFC-e for async processing via Cloud Function. */
export function enqueueSaleNfce(input: {
  enterpriseId: string;
  saleId: string;
}): Promise<{ saleId: string; nfceStatus: string; skipped?: boolean }> {
  return call<typeof input, { saleId: string; nfceStatus: string; skipped?: boolean }>(
    'enqueueSaleNfce',
    input
  );
}

/**
 * Best-effort NFC-e after a sale is persisted.
 * Tries to issue immediately; on failure, enqueues for retry.
 * Any error is swallowed — the sale is already committed.
 */
export async function enqueueNfceAfterSale(
  enterpriseId: string,
  saleId: string,
  nfceEnabled: boolean | undefined
): Promise<void> {
  if (!nfceEnabled) return;
  try {
    await issueSaleNfce({ enterpriseId, saleId });
  } catch {
    try {
      await enqueueSaleNfce({ enterpriseId, saleId });
    } catch {
      // Offline / CF unreachable — scheduler or manual retry later
    }
  }
}
