export type WaiterLoginQrPayload = {
  enterpriseId: string;
  uid: string;
  version: number;
};

export type WaiterLoginQrScanState = {
  lastPayload: string | null;
  present: boolean;
};

export type WaiterLoginQrScanResult = {
  accept: boolean;
  next: WaiterLoginQrScanState;
};

export function parseWaiterLoginQrPayload(payload: string): WaiterLoginQrPayload | null {
  const raw = payload.trim();
  const parts = raw.split('.');
  if (parts.length !== 5) return null;
  const [prefix, enterpriseId, uid, versionRaw, hmac] = parts;
  if (prefix !== 'W1') return null;
  if (!enterpriseId || !uid) return null;
  if (!/^[1-9][0-9]*$/.test(versionRaw)) return null;
  if (!hmac || !/^[A-Za-z0-9_-]+$/.test(hmac)) return null;
  return { enterpriseId, uid, version: Number(versionRaw) };
}

/**
 * Waiter QR login gate: the same payload is accepted again only after it leaves
 * the lens (`present === false`). Elapsed time does not re-open a still-visible badge.
 * A different payload is accepted immediately.
 */
export function shouldAcceptWaiterLoginQrScan(
  state: WaiterLoginQrScanState,
  payload: string
): WaiterLoginQrScanResult {
  if (state.lastPayload === null || state.lastPayload !== payload || !state.present) {
    return {
      accept: true,
      next: { lastPayload: payload, present: true },
    };
  }

  return {
    accept: false,
    next: { ...state, present: true },
  };
}