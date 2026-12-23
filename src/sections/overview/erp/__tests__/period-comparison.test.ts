import type { Sale } from 'src/api/firestore/sales';

import dayjs from 'dayjs';
import { it, expect, describe } from 'vitest';

import { computePeriodComparisonSeries } from '../period-comparison';

// ----------------------------------------------------------------------

function makeSale(id: string, createdAt: string, total: number): Sale {
  return {
    id,
    code: id,
    items: [],
    subtotal: total,
    discountAmount: 0,
    discountPercent: 0,
    total,
    totalCost: total * 0.4,
    grossProfit: total * 0.6,
    payments: [{ method: 'pix', amount: total }],
    paidAmount: total,
    changeAmount: 0,
    status: 'completed',
    createdAt,
    updatedAt: createdAt,
  };
}

describe('period-comparison', () => {
  it('fills zero days and aligns previous period by relative day index', () => {
    const currentBounds = {
      start: dayjs('2026-12-10').startOf('day'),
      end: dayjs('2026-12-14').endOf('day'),
    };
    const previousBounds = {
      start: dayjs('2026-12-05').startOf('day'),
      end: dayjs('2026-12-09').endOf('day'),
    };

    const sales: Sale[] = [
      makeSale('prev-1', '2026-12-07T12:00:00.000Z', 100), // day index 2 of previous
      makeSale('curr-1', '2026-12-12T12:00:00.000Z', 250), // day index 2 of current
    ];

    const series = computePeriodComparisonSeries({
      sales,
      currentBounds,
      previousBounds,
      granularity: 'day',
    });

    expect(series.labels).toEqual(['10/12', '11/12', '12/12', '13/12', '14/12']);
    expect(series.currentRevenue).toEqual([0, 0, 250, 0, 0]);
    expect(series.previousRevenue).toEqual([0, 0, 100, 0, 0]);
    expect(series.currentTotalRevenue).toBe(250);
    expect(series.previousTotalRevenue).toBe(100);
    expect(series.revenueDeltaPercent).toBe(150);
  });

  it('aggregates cleanly by week and month granularities', () => {
    const currentBounds = {
      start: dayjs('2026-12-01').startOf('day'),
      end: dayjs('2026-12-14').endOf('day'),
    };
    const previousBounds = {
      start: dayjs('2026-11-17').startOf('day'),
      end: dayjs('2026-11-30').endOf('day'),
    };

    const sales: Sale[] = [
      makeSale('s1', '2026-12-02T12:00:00.000Z', 120),
      makeSale('s2', '2026-12-10T12:00:00.000Z', 180),
      makeSale('p1', '2026-11-20T12:00:00.000Z', 100),
    ];

    const weekly = computePeriodComparisonSeries({
      sales,
      currentBounds,
      previousBounds,
      granularity: 'week',
    });
    expect(weekly.currentRevenue.length).toBe(2);
    expect(weekly.currentRevenue).toEqual([120, 180]);
    expect(weekly.previousRevenue).toEqual([100, 0]);

    const monthly = computePeriodComparisonSeries({
      sales,
      currentBounds,
      previousBounds,
      granularity: 'month',
    });
    expect(monthly.currentRevenue).toEqual([300]);
    expect(monthly.previousRevenue).toEqual([100]);
  });
});
