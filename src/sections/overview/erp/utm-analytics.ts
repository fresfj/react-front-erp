import type { PeriodBounds } from 'src/components/period-filter';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import { isIsoInPeriodBounds } from 'src/components/period-filter';

// ----------------------------------------------------------------------

export type UtmGroupRow = {
  key: string;
  source: string;
  medium: string;
  campaign: string;
  ordersCount: number;
  revenue: number;
  avgTicket: number;
};

export type UtmAttributionSummary = {
  totalDigitalOrders: number;
  ordersWithUtm: number;
  ordersWithoutUtm: number;
  utmCoveragePercent: number;
  rows: UtmGroupRow[];
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeUtmAttribution(params: {
  onlineOrders: OnlineOrder[];
  bounds: PeriodBounds;
}): UtmAttributionSummary {
  const validDigital = params.onlineOrders.filter((order) => {
    if (!isIsoInPeriodBounds(order.createdAt, params.bounds)) return false;
    const status = order.fulfillmentStatus || order.status;
    if (status === 'rejected' || status === 'cancelled') return false;
    return true;
  });

  const map = new Map<string, UtmGroupRow>();
  let ordersWithUtm = 0;

  validDigital.forEach((order) => {
    const {utm} = order;
    const hasUtm = Boolean(utm && (utm.source || utm.medium || utm.campaign));
    if (!hasUtm || !utm) return;

    ordersWithUtm += 1;
    const source = utm.source || '(direto)';
    const medium = utm.medium || '(nenhum)';
    const campaign = utm.campaign || '(sem campanha)';
    const key = `${source}|${medium}|${campaign}`;
    const rev = Number(order.total) || 0;

    const existing = map.get(key) ?? {
      key,
      source,
      medium,
      campaign,
      ordersCount: 0,
      revenue: 0,
      avgTicket: 0,
    };

    existing.ordersCount += 1;
    existing.revenue = round2(existing.revenue + rev);
    existing.avgTicket = round2(existing.revenue / existing.ordersCount);
    map.set(key, existing);
  });

  const totalDigitalOrders = validDigital.length;
  const ordersWithoutUtm = Math.max(0, totalDigitalOrders - ordersWithUtm);

  return {
    totalDigitalOrders,
    ordersWithUtm,
    ordersWithoutUtm,
    utmCoveragePercent:
      totalDigitalOrders > 0 ? round2((ordersWithUtm / totalDigitalOrders) * 100) : 0,
    rows: Array.from(map.values()).sort((a, b) => b.revenue - a.revenue),
  };
}
