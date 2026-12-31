export type WaiterTableOrderItem = {
  productId: string;
  productName: string;
  productSku: string;
  unit: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  complements?: unknown[];
  notes?: string;
};

export function isValidWaiterTableOrder(data: {
  orderSource?: unknown;
  deliveryType?: unknown;
  items?: unknown;
  subtotal?: unknown;
  total?: unknown;
  customerName?: unknown;
  notes?: unknown;
}): boolean {
  if (data.orderSource !== 'waiter' || data.deliveryType !== 'table') return false;
  if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 100) return false;
  if (typeof data.subtotal !== 'number' || data.subtotal < 0) return false;
  if (typeof data.total !== 'number' || data.total < 0) return false;
  if (data.customerName != null && (typeof data.customerName !== 'string' || data.customerName.length > 120)) {
    return false;
  }
  if (data.notes != null && (typeof data.notes !== 'string' || data.notes.length > 500)) return false;
  return true;
}