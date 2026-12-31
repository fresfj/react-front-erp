/**
 * In-memory PDV scan session. The scan route is a root fullScreenModal
 * sibling of `(app)`, so cart handlers live here while the POS tab stays
 * mounted underneath on native and on web.
 */

export type PosScanCartRow = {
  key: string;
  productName: string;
  qty: number;
  unitPrice: number;
};

export type PosScanSession = {
  rows: PosScanCartRow[];
  onClear: () => void;
  onCode: (code: string) => void;
  onDecrease: (key: string) => void;
  onIncrease: (key: string) => void;
};

let current: PosScanSession | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function bindPosScanSession(session: PosScanSession) {
  current = session;
  emit();
}

export function unbindPosScanSession() {
  current = null;
  emit();
}

export function getPosScanSession(): PosScanSession | null {
  return current;
}

export function subscribePosScanSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
