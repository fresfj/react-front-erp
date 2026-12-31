import type { LocaleKey } from '@/i18n';

export function tableOrderStatusKey(fulfillmentStatus: string): LocaleKey {
  if (fulfillmentStatus === 'delivered') return 'tables.order.delivered';
  if (fulfillmentStatus === 'ready' || fulfillmentStatus === 'out_for_delivery') {
    return 'tables.order.ready';
  }
  return 'tables.order.preparing';
}

export function canDeliverTableOrder(fulfillmentStatus: string): boolean {
  return (
    fulfillmentStatus === 'accepted' ||
    fulfillmentStatus === 'preparing' ||
    fulfillmentStatus === 'ready' ||
    fulfillmentStatus === 'out_for_delivery'
  );
}

export function needsDeliverConfirm(fulfillmentStatus: string): boolean {
  return canDeliverTableOrder(fulfillmentStatus) && fulfillmentStatus !== 'ready';
}

export function visibleTableOrderItems(
  items: { productName: string; qty: number }[],
  max = 3
): { shown: { productName: string; qty: number }[]; extra: number } {
  const shown = items.slice(0, max);
  return { shown, extra: Math.max(0, items.length - shown.length) };
}