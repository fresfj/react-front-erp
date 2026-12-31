export type KitchenReadyOrder = {
  id: string;
  tableId: string;
  tableNumber: string;
  code: string;
};

export function kitchenReadyAlertId(orderId: string): string {
  return `ready:${orderId}`;
}

export function collectNewKitchenReady(
  seen: Set<string>,
  rows: KitchenReadyOrder[]
): KitchenReadyOrder[] {
  return rows.filter((row) => row.id && !seen.has(kitchenReadyAlertId(row.id)));
}

export function shouldShowKitchenReadyBanner(
  orderTableId: string,
  viewedTableId: string | null
): boolean {
  return Boolean(orderTableId) && orderTableId !== viewedTableId;
}
