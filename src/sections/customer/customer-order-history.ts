import type { Sale } from 'src/api/firestore/sales';
import type { Customer } from 'src/api/firestore/customers';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import { paths } from 'src/routes/paths';

import { normalizeCustomerPhone } from 'src/api/firestore/customers';

// ----------------------------------------------------------------------

export type CustomerOrderChannel = 'pos' | 'table' | 'online';

export type CustomerOrderHistoryRow = {
  id: string;
  code: string;
  createdAt: string;
  channel: CustomerOrderChannel;
  statusKey: string;
  statusColor: 'success' | 'warning' | 'error' | 'info' | 'default';
  total: number;
  paymentMethods: string[];
  itemsLabel: string;
  href: string;
};

function phonesMatch(left?: string, right?: string): boolean {
  const a = normalizeCustomerPhone(left);
  const b = normalizeCustomerPhone(right);
  return a.length >= 10 && a === b;
}

export function saleBelongsToCustomer(sale: Sale, customer: Customer): boolean {
  if (sale.customerId && sale.customerId === customer.id) return true;
  return phonesMatch(sale.customerPhone, customer.phone);
}

export function onlineOrderBelongsToCustomer(order: OnlineOrder, customer: Customer): boolean {
  return phonesMatch(order.customerPhone, customer.phone);
}

function saleChannel(sale: Sale): CustomerOrderChannel {
  if (sale.channel === 'table' || sale.orderSource === 'table_qr' || sale.orderSource === 'waiter') {
    return 'table';
  }
  if (sale.channel === 'online' || sale.onlineOrderId) return 'online';
  return 'pos';
}

function onlineChannel(order: OnlineOrder): CustomerOrderChannel {
  if (
    order.deliveryType === 'table' ||
    order.orderSource === 'table_qr' ||
    order.orderSource === 'waiter'
  ) {
    return 'table';
  }
  return 'online';
}

function itemsLabel(items: { qty: number; productName: string }[]): string {
  if (!items.length) return '—';
  return items
    .slice(0, 3)
    .map((item) => `${item.qty}x ${item.productName}`)
    .join(', ');
}

function onlineStatus(order: OnlineOrder): Pick<CustomerOrderHistoryRow, 'statusKey' | 'statusColor'> {
  if (order.status === 'rejected') return { statusKey: 'rejected', statusColor: 'error' };
  if (order.status === 'cancelled') return { statusKey: 'cancelled', statusColor: 'error' };
  if (order.status === 'accepted') return { statusKey: 'accepted', statusColor: 'info' };
  return { statusKey: 'pending', statusColor: 'warning' };
}

export function buildCustomerOrderHistory(
  customer: Customer,
  sales: Sale[],
  onlineOrders: OnlineOrder[]
): CustomerOrderHistoryRow[] {
  const customerSales = sales.filter((sale) => saleBelongsToCustomer(sale, customer));
  const linkedOnlineIds = new Set(
    customerSales.map((sale) => sale.onlineOrderId).filter((id): id is string => Boolean(id))
  );
  const linkedSaleIds = new Set(customerSales.map((sale) => sale.id));

  const saleRows: CustomerOrderHistoryRow[] = customerSales.map((sale) => ({
    id: `sale-${sale.id}`,
    code: sale.code || sale.id,
    createdAt: sale.createdAt,
    channel: saleChannel(sale),
    statusKey: sale.status === 'cancelled' ? 'cancelled' : 'completed',
    statusColor: sale.status === 'cancelled' ? 'error' : 'success',
    total: sale.total,
    paymentMethods: sale.payments.map((payment) => payment.method),
    itemsLabel: itemsLabel(sale.items),
    href: paths.dashboard.pos.saleDetails(sale.id),
  }));

  const onlineRows: CustomerOrderHistoryRow[] = onlineOrders
    .filter((order) => onlineOrderBelongsToCustomer(order, customer))
    .filter(
      (order) =>
        !linkedOnlineIds.has(order.id) && !(order.saleId && linkedSaleIds.has(order.saleId))
    )
    .map((order) => ({
      id: `online-${order.id}`,
      code: order.code || order.id,
      createdAt: order.createdAt,
      channel: onlineChannel(order),
      ...onlineStatus(order),
      total: order.total,
      paymentMethods: order.paymentMethod ? [order.paymentMethod] : [],
      itemsLabel: itemsLabel(order.items),
      href: order.saleId
        ? paths.dashboard.pos.saleDetails(order.saleId)
        : paths.dashboard.pos.onlineOrders,
    }));

  return [...saleRows, ...onlineRows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
