import type { Sale } from 'src/api/firestore/sales';
import type { PeriodBounds } from 'src/components/period-filter';

import dayjs from 'dayjs';

import { isIsoInPeriodBounds } from 'src/components/period-filter';

import { calcGrowthPercent } from './erp-analytics';

// ----------------------------------------------------------------------

export type TimeGranularity = 'day' | 'week' | 'month';

export type PeriodComparisonSeries = {
  granularity: TimeGranularity;
  labels: string[];
  currentRevenue: number[];
  previousRevenue: number[];
  currentOrders: number[];
  previousOrders: number[];
  currentTotalRevenue: number;
  previousTotalRevenue: number;
  revenueDeltaPercent: number;
  currentTotalOrders: number;
  previousTotalOrders: number;
  ordersDeltaPercent: number;
};

type DayBucket = {
  date: dayjs.Dayjs;
  revenue: number;
  orders: number;
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function buildDailyBuckets(sales: Sale[], bounds: PeriodBounds | null): DayBucket[] {
  if (!bounds || !bounds.start || !bounds.end) return [];

  const startDay = bounds.start.startOf('day');
  const endDay = bounds.end.startOf('day');
  const spanDays = Math.max(1, endDay.diff(startDay, 'day') + 1);

  const byKey = new Map<string, { revenue: number; orders: number }>();

  sales.forEach((sale) => {
    if (sale.status !== 'completed' || !isIsoInPeriodBounds(sale.createdAt, bounds)) {
      return;
    }
    const dayKey = dayjs(sale.createdAt).format('YYYY-MM-DD');
    const cur = byKey.get(dayKey) ?? { revenue: 0, orders: 0 };
    cur.revenue += Number(sale.total) || 0;
    cur.orders += 1;
    byKey.set(dayKey, cur);
  });

  const buckets: DayBucket[] = [];
  for (let i = 0; i < spanDays; i += 1) {
    const date = startDay.add(i, 'day');
    const key = date.format('YYYY-MM-DD');
    const stats = byKey.get(key) ?? { revenue: 0, orders: 0 };
    buckets.push({
      date,
      revenue: round2(stats.revenue),
      orders: stats.orders,
    });
  }
  return buckets;
}

function groupByWeekIndex(days: DayBucket[]): Array<{ label: string; revenue: number; orders: number }> {
  const result: Array<{ label: string; revenue: number; orders: number }> = [];
  for (let i = 0; i < days.length; i += 7) {
    const slice = days.slice(i, i + 7);
    const first = slice[0].date;
    const last = slice[slice.length - 1].date;
    const label =
      slice.length === 1
        ? first.format('DD/MM')
        : `${first.format('DD/MM')}–${last.format('DD/MM')}`;
    const revenue = round2(slice.reduce((acc, d) => acc + d.revenue, 0));
    const orders = slice.reduce((acc, d) => acc + d.orders, 0);
    result.push({ label, revenue, orders });
  }
  return result;
}

function groupByMonth(days: DayBucket[]): Array<{ label: string; revenue: number; orders: number }> {
  const map = new Map<string, { label: string; revenue: number; orders: number }>();
  days.forEach((d) => {
    const key = d.date.format('YYYY-MM');
    const existing = map.get(key) ?? {
      label: d.date.format('MM/YYYY'),
      revenue: 0,
      orders: 0,
    };
    existing.revenue = round2(existing.revenue + d.revenue);
    existing.orders += d.orders;
    map.set(key, existing);
  });
  return Array.from(map.values());
}

export function computePeriodComparisonSeries(params: {
  sales: Sale[];
  currentBounds: PeriodBounds;
  previousBounds: PeriodBounds | null;
  granularity: TimeGranularity;
}): PeriodComparisonSeries {
  const currentDays = buildDailyBuckets(params.sales, params.currentBounds);
  const previousDays = buildDailyBuckets(params.sales, params.previousBounds);

  let labels: string[] = [];
  let currentRevenue: number[] = [];
  let previousRevenue: number[] = [];
  let currentOrders: number[] = [];
  let previousOrders: number[] = [];

  if (params.granularity === 'day') {
    labels = currentDays.map((d) => d.date.format('DD/MM'));
    currentRevenue = currentDays.map((d) => d.revenue);
    currentOrders = currentDays.map((d) => d.orders);
    previousRevenue = currentDays.map((_, idx) => previousDays[idx]?.revenue ?? 0);
    previousOrders = currentDays.map((_, idx) => previousDays[idx]?.orders ?? 0);
  } else if (params.granularity === 'week') {
    const currWeeks = groupByWeekIndex(currentDays);
    const prevWeeks = groupByWeekIndex(previousDays);
    labels = currWeeks.map((w) => w.label);
    currentRevenue = currWeeks.map((w) => w.revenue);
    currentOrders = currWeeks.map((w) => w.orders);
    previousRevenue = currWeeks.map((_, idx) => prevWeeks[idx]?.revenue ?? 0);
    previousOrders = currWeeks.map((_, idx) => prevWeeks[idx]?.orders ?? 0);
  } else {
    const currMonths = groupByMonth(currentDays);
    const prevMonths = groupByMonth(previousDays);
    labels = currMonths.map((m) => m.label);
    currentRevenue = currMonths.map((m) => m.revenue);
    currentOrders = currMonths.map((m) => m.orders);
    previousRevenue = currMonths.map((_, idx) => prevMonths[idx]?.revenue ?? 0);
    previousOrders = currMonths.map((_, idx) => prevMonths[idx]?.orders ?? 0);
  }

  const currentTotalRevenue = round2(currentDays.reduce((acc, d) => acc + d.revenue, 0));
  const previousTotalRevenue = round2(previousDays.reduce((acc, d) => acc + d.revenue, 0));
  const currentTotalOrders = currentDays.reduce((acc, d) => acc + d.orders, 0);
  const previousTotalOrders = previousDays.reduce((acc, d) => acc + d.orders, 0);

  return {
    granularity: params.granularity,
    labels,
    currentRevenue,
    previousRevenue,
    currentOrders,
    previousOrders,
    currentTotalRevenue,
    previousTotalRevenue,
    revenueDeltaPercent: calcGrowthPercent(currentTotalRevenue, previousTotalRevenue),
    currentTotalOrders,
    previousTotalOrders,
    ordersDeltaPercent: calcGrowthPercent(currentTotalOrders, previousTotalOrders),
  };
}
