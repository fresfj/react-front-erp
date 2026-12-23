import type { PeriodBounds } from 'src/components/period-filter';
import type { OnlineOrder, ComplementGroup } from 'src/api/firestore/online-orders';

import { filterValidOnlineOrdersByBounds } from './menu-analytics';

// ----------------------------------------------------------------------

export type ComplementGroupMetricRow = {
  groupId: string;
  groupName: string;
  timesSelected: number;
  totalQty: number;
  revenue: number;
  sharePercent: number;
  activeInCatalog: boolean;
};

export type ComplementOptionMetricRow = {
  key: string;
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  timesSelected: number;
  totalQty: number;
  revenue: number;
  avgUnitPrice: number;
  sharePercent: number;
  activeInCatalog: boolean;
};

export type ComplementAnalyticsSummary = {
  totalOrders: number;
  ordersWithComplements: number;
  ordersWithoutComplements: number;
  adoptionRatePercent: number | null;
  complementsRevenue: number;
  onlineSubtotal: number;
  complementsRevenueSharePercent: number | null;
  avgTicketWithComplements: number | null;
  avgTicketWithoutComplements: number | null;
  ticketLiftAmount: number | null;
  ticketLiftPercent: number | null;
  configuredGroupsCount: number;
  groups: ComplementGroupMetricRow[];
  options: ComplementOptionMetricRow[];
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeComplementAnalytics(params: {
  onlineOrders: OnlineOrder[];
  complementGroups: ComplementGroup[];
  bounds: PeriodBounds;
}): ComplementAnalyticsSummary {
  const { onlineOrders, complementGroups, bounds } = params;
  const orders = filterValidOnlineOrdersByBounds(onlineOrders, bounds);

  const activeGroupIds = new Set(
    complementGroups.filter((g) => g.active !== false).map((g) => g.id)
  );
  const activeOptionKeys = new Set<string>();
  complementGroups.forEach((g) => {
    if (g.active === false) return;
    g.options.forEach((opt) => {
      if (opt.active !== false) {
        activeOptionKeys.add(`${g.id}:${opt.id}`);
      }
    });
  });

  let ordersWithComplements = 0;
  let ordersWithoutComplements = 0;
  let totalRevenueWithComplements = 0;
  let totalRevenueWithoutComplements = 0;
  let complementsRevenue = 0;
  let onlineSubtotal = 0;

  const groupMap = new Map<
    string,
    { groupId: string; groupName: string; timesSelected: number; totalQty: number; revenue: number }
  >();
  const optionMap = new Map<
    string,
    {
      key: string;
      groupId: string;
      groupName: string;
      optionId: string;
      optionName: string;
      timesSelected: number;
      totalQty: number;
      revenue: number;
    }
  >();

  orders.forEach((order) => {
    onlineSubtotal += Number(order.subtotal || 0);
    let orderHasComplement = false;

    (order.items || []).forEach((item) => {
      const itemQty = Math.max(1, Number(item.qty || 1));
      const comps = Array.isArray(item.complements) ? item.complements : [];

      comps.forEach((comp) => {
        const compQty = Number(comp.qty || 0);
        if (compQty <= 0) return;

        orderHasComplement = true;
        const totalUnits = compQty * itemQty;
        const unitPrice = Math.max(0, Number(comp.unitPrice || 0));
        const rev = unitPrice * totalUnits;
        complementsRevenue += rev;

        const gId = comp.groupId || 'unknown-group';
        const gName = comp.groupName || 'Grupo de adicionais';
        const gEntry = groupMap.get(gId) || {
          groupId: gId,
          groupName: gName,
          timesSelected: 0,
          totalQty: 0,
          revenue: 0,
        };
        gEntry.timesSelected += 1;
        gEntry.totalQty += totalUnits;
        gEntry.revenue += rev;
        groupMap.set(gId, gEntry);

        const oId = comp.optionId || comp.optionName || 'unknown-option';
        const optKey = `${gId}:${oId}`;
        const oEntry = optionMap.get(optKey) || {
          key: optKey,
          groupId: gId,
          groupName: gName,
          optionId: oId,
          optionName: comp.optionName || 'Adicional',
          timesSelected: 0,
          totalQty: 0,
          revenue: 0,
        };
        oEntry.timesSelected += 1;
        oEntry.totalQty += totalUnits;
        oEntry.revenue += rev;
        optionMap.set(optKey, oEntry);
      });
    });

    const orderTotal = Number(order.total || 0);
    if (orderHasComplement) {
      ordersWithComplements += 1;
      totalRevenueWithComplements += orderTotal;
    } else {
      ordersWithoutComplements += 1;
      totalRevenueWithoutComplements += orderTotal;
    }
  });

  const totalOrders = orders.length;
  const adoptionRatePercent =
    totalOrders > 0 ? round2((ordersWithComplements / totalOrders) * 100) : null;

  const avgTicketWithComplements =
    ordersWithComplements > 0 ? round2(totalRevenueWithComplements / ordersWithComplements) : null;
  const avgTicketWithoutComplements =
    ordersWithoutComplements > 0
      ? round2(totalRevenueWithoutComplements / ordersWithoutComplements)
      : null;

  const ticketLiftAmount =
    avgTicketWithComplements !== null && avgTicketWithoutComplements !== null
      ? round2(avgTicketWithComplements - avgTicketWithoutComplements)
      : null;

  const ticketLiftPercent =
    ticketLiftAmount !== null &&
    avgTicketWithoutComplements !== null &&
    avgTicketWithoutComplements > 0
      ? round2((ticketLiftAmount / avgTicketWithoutComplements) * 100)
      : null;

  const totalSelections = Array.from(groupMap.values()).reduce(
    (sum, g) => sum + g.timesSelected,
    0
  );

  const groups: ComplementGroupMetricRow[] = Array.from(groupMap.values())
    .map((g) => ({
      ...g,
      revenue: round2(g.revenue),
      sharePercent:
        complementsRevenue > 0
          ? round2((g.revenue / complementsRevenue) * 100)
          : totalSelections > 0
            ? round2((g.timesSelected / totalSelections) * 100)
            : 0,
      activeInCatalog: activeGroupIds.has(g.groupId),
    }))
    .sort((a, b) => {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return b.totalQty - a.totalQty;
    });

  const options: ComplementOptionMetricRow[] = Array.from(optionMap.values())
    .map((o) => ({
      ...o,
      revenue: round2(o.revenue),
      avgUnitPrice: o.totalQty > 0 ? round2(o.revenue / o.totalQty) : 0,
      sharePercent:
        complementsRevenue > 0
          ? round2((o.revenue / complementsRevenue) * 100)
          : totalSelections > 0
            ? round2((o.timesSelected / totalSelections) * 100)
            : 0,
      activeInCatalog: activeOptionKeys.has(o.key),
    }))
    .sort((a, b) => {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return b.totalQty - a.totalQty;
    });

  return {
    totalOrders,
    ordersWithComplements,
    ordersWithoutComplements,
    adoptionRatePercent,
    complementsRevenue: round2(complementsRevenue),
    onlineSubtotal: round2(onlineSubtotal),
    complementsRevenueSharePercent:
      onlineSubtotal > 0 ? round2((complementsRevenue / onlineSubtotal) * 100) : null,
    avgTicketWithComplements,
    avgTicketWithoutComplements,
    ticketLiftAmount,
    ticketLiftPercent,
    configuredGroupsCount: complementGroups.filter((g) => g.active !== false).length,
    groups,
    options,
  };
}
