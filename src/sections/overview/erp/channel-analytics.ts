import type { Sale } from 'src/api/firestore/sales';
import type { PeriodBounds } from 'src/components/period-filter';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import dayjs from 'dayjs';

import { isIsoInPeriodBounds } from 'src/components/period-filter';

// ----------------------------------------------------------------------

export type DerivedSaleChannel = 'pos' | 'table' | 'online_catalog' | 'order_manager';

export const DERIVED_CHANNEL_ORDER: DerivedSaleChannel[] = [
  'pos',
  'table',
  'online_catalog',
  'order_manager',
];

export type ChannelMetricBucket = {
  channel: DerivedSaleChannel;
  revenue: number;
  cogs: number;
  grossProfit: number;
  marginPercent: number | null;
  ordersCount: number;
  itemsCount: number;
  avgTicket: number;
  revenueSharePercent: number;
  ordersSharePercent: number;
};

export type ChannelDailyPoint4Way = {
  date: string;
  posRevenue: number;
  tableRevenue: number;
  onlineCatalogRevenue: number;
  orderManagerRevenue: number;
  posCount: number;
  tableCount: number;
  onlineCatalogCount: number;
  orderManagerCount: number;
};

export type ChannelBreakdown4Way = {
  byChannel: Record<DerivedSaleChannel, ChannelMetricBucket>;
  ordered: ChannelMetricBucket[];
  totalRevenue: number;
  totalCogs: number;
  totalGrossProfit: number;
  totalMarginPercent: number | null;
  totalOrders: number;
  totalItems: number;
  avgTicket: number;
  totalDiscountAndCoupons: number;
  dailySeries: ChannelDailyPoint4Way[];
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function resolveDerivedSaleChannel(
  sale: Sale,
  onlineOrderById?: Map<string, OnlineOrder>
): DerivedSaleChannel {
  if (sale.channel === 'table' || Boolean(sale.tableId || sale.tableSessionId)) {
    return 'table';
  }

  const isOnline = sale.channel === 'online' || Boolean(sale.onlineOrderId);
  if (!isOnline) {
    return 'pos';
  }

  const linkedOrder = sale.onlineOrderId ? onlineOrderById?.get(sale.onlineOrderId) : undefined;
  const source = sale.orderSource || linkedOrder?.orderSource;

  if (source === 'whatsapp' || source === 'waiter' || source === 'order_manager') {
    return 'order_manager';
  }

  return 'online_catalog';
}

function emptyBucket(channel: DerivedSaleChannel): ChannelMetricBucket {
  return {
    channel,
    revenue: 0,
    cogs: 0,
    grossProfit: 0,
    marginPercent: null,
    ordersCount: 0,
    itemsCount: 0,
    avgTicket: 0,
    revenueSharePercent: 0,
    ordersSharePercent: 0,
  };
}

export function computeChannelBreakdown4Way(params: {
  sales: Sale[];
  onlineOrders?: OnlineOrder[];
  bounds: PeriodBounds;
}): ChannelBreakdown4Way {
  const orderMap = new Map<string, OnlineOrder>();
  (params.onlineOrders ?? []).forEach((order) => {
    orderMap.set(order.id, order);
  });

  const byChannel: Record<DerivedSaleChannel, ChannelMetricBucket> = {
    pos: emptyBucket('pos'),
    table: emptyBucket('table'),
    online_catalog: emptyBucket('online_catalog'),
    order_manager: emptyBucket('order_manager'),
  };

  const dailyMap = new Map<string, ChannelDailyPoint4Way>();

  let totalRevenue = 0;
  let totalCogs = 0;
  let totalOrders = 0;
  let totalItems = 0;
  let totalDiscountAndCoupons = 0;

  params.sales.forEach((sale) => {
    if (sale.status !== 'completed' || !isIsoInPeriodBounds(sale.createdAt, params.bounds)) {
      return;
    }

    const channel = resolveDerivedSaleChannel(sale, orderMap);
    const revenue = Number(sale.total) || 0;
    const cogs = Number(sale.totalCost) || 0;
    const itemsQty = (sale.items || []).reduce((acc, item) => acc + (Number(item.qty) || 0), 0);
    const discountAndCoupon =
      Math.max(0, Number(sale.discountAmount) || 0) +
      Math.max(0, Number(sale.couponDiscount) || 0);

    const bucket = byChannel[channel];
    bucket.revenue += revenue;
    bucket.cogs += cogs;
    bucket.ordersCount += 1;
    bucket.itemsCount += itemsQty;

    totalRevenue += revenue;
    totalCogs += cogs;
    totalOrders += 1;
    totalItems += itemsQty;
    totalDiscountAndCoupons += discountAndCoupon;

    const dayKey = sale.createdAt ? dayjs(sale.createdAt).format('YYYY-MM-DD') : '';
    if (dayKey) {
      const point = dailyMap.get(dayKey) ?? {
        date: dayKey,
        posRevenue: 0,
        tableRevenue: 0,
        onlineCatalogRevenue: 0,
        orderManagerRevenue: 0,
        posCount: 0,
        tableCount: 0,
        onlineCatalogCount: 0,
        orderManagerCount: 0,
      };

      if (channel === 'pos') {
        point.posRevenue = round2(point.posRevenue + revenue);
        point.posCount += 1;
      } else if (channel === 'table') {
        point.tableRevenue = round2(point.tableRevenue + revenue);
        point.tableCount += 1;
      } else if (channel === 'online_catalog') {
        point.onlineCatalogRevenue = round2(point.onlineCatalogRevenue + revenue);
        point.onlineCatalogCount += 1;
      } else {
        point.orderManagerRevenue = round2(point.orderManagerRevenue + revenue);
        point.orderManagerCount += 1;
      }

      dailyMap.set(dayKey, point);
    }
  });

  const roundedTotalRevenue = round2(totalRevenue);
  const roundedTotalCogs = round2(totalCogs);
  const roundedTotalGrossProfit = round2(roundedTotalRevenue - roundedTotalCogs);

  DERIVED_CHANNEL_ORDER.forEach((key) => {
    const b = byChannel[key];
    b.revenue = round2(b.revenue);
    b.cogs = round2(b.cogs);
    b.grossProfit = round2(b.revenue - b.cogs);
    b.itemsCount = round2(b.itemsCount);
    b.marginPercent = b.revenue > 0 ? round2((b.grossProfit / b.revenue) * 100) : null;
    b.avgTicket = b.ordersCount > 0 ? round2(b.revenue / b.ordersCount) : 0;
    b.revenueSharePercent =
      roundedTotalRevenue > 0 ? round2((b.revenue / roundedTotalRevenue) * 100) : 0;
    b.ordersSharePercent = totalOrders > 0 ? round2((b.ordersCount / totalOrders) * 100) : 0;
  });

  return {
    byChannel,
    ordered: DERIVED_CHANNEL_ORDER.map((k) => byChannel[k]),
    totalRevenue: roundedTotalRevenue,
    totalCogs: roundedTotalCogs,
    totalGrossProfit: roundedTotalGrossProfit,
    totalMarginPercent:
      roundedTotalRevenue > 0
        ? round2((roundedTotalGrossProfit / roundedTotalRevenue) * 100)
        : null,
    totalOrders,
    totalItems: round2(totalItems),
    avgTicket: totalOrders > 0 ? round2(roundedTotalRevenue / totalOrders) : 0,
    totalDiscountAndCoupons: round2(totalDiscountAndCoupons),
    dailySeries: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}
