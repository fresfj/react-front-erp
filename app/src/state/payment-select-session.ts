/**
 * In-memory payment picker. POS and pre-bill bind the current method;
 * the formSheet route writes the choice back through onSelect.
 */

export type PaymentSelectMethod = 'cash' | 'pix' | 'credit_card' | 'debit_card';

export type PaymentSelectSession = {
  selected: PaymentSelectMethod | null;
  onSelect: (method: PaymentSelectMethod) => void;
};

let current: PaymentSelectSession | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function bindPaymentSelectSession(session: PaymentSelectSession) {
  current = session;
  emit();
}

export function unbindPaymentSelectSession() {
  current = null;
  emit();
}

export function getPaymentSelectSession(): PaymentSelectSession | null {
  return current;
}

export function subscribePaymentSelectSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
