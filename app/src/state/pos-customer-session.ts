/**
 * In-memory PDV customer draft. The formSheet route is a sibling of `(app)`.
 */

export type PosCustomerSession = {
  name: string;
  phone: string;
  onSave: (name: string, phone: string) => void;
};

let current: PosCustomerSession | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function bindPosCustomerSession(session: PosCustomerSession) {
  current = session;
  emit();
}

export function unbindPosCustomerSession() {
  current = null;
  emit();
}

export function getPosCustomerSession(): PosCustomerSession | null {
  return current;
}

export function subscribePosCustomerSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
