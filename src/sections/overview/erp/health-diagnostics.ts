import type { CashSession } from 'src/api/firestore/cash-sessions';
import type { OnlineOrder } from 'src/api/firestore/online-orders';

import dayjs from 'dayjs';

import { paths } from 'src/routes/paths';

import type { UtmAttributionSummary } from './utm-analytics';
import type { LowStockAlert, ExpiringBatchAlert } from './erp-analytics';

// ----------------------------------------------------------------------

export type HealthSeverity = 'critical' | 'warning' | 'info';
export type OverallHealthStatus = 'healthy' | 'attention' | 'critical';

export type HealthActionItem = {
  id: string;
  severity: HealthSeverity;
  titleKey: string;
  descriptionKey: string;
  params?: Record<string, string | number>;
  count?: number;
  ctaLabelKey: string;
  ctaHref: string;
};

export type SystemHealthReport = {
  status: OverallHealthStatus;
  summaryKey: string;
  criticalCount: number;
  warningCount: number;
  actions: HealthActionItem[];
};

const SEVERITY_RANK: Record<HealthSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const STUCK_ORDER_MINUTES = 15;

export function computeSystemHealth(params: {
  cashSessions: CashSession[];
  onlineOrders: OnlineOrder[];
  lowStock: LowStockAlert[];
  expiringBatches: ExpiringBatchAlert[];
  payablesOverdue: number;
  receivablesOverdue: number;
  utmSummary?: UtmAttributionSummary;
  incompleteRecipesCount?: number;
  referenceDate?: dayjs.Dayjs;
}): SystemHealthReport {
  const now = params.referenceDate ?? dayjs();
  const actions: HealthActionItem[] = [];

  const hasOpenCash = params.cashSessions.some((s) => s.status === 'open');
  if (!hasOpenCash) {
    actions.push({
      id: 'cash_closed',
      severity: 'critical',
      titleKey: 'dashboardAnalytics.health.actions.cashClosed.title',
      descriptionKey: 'dashboardAnalytics.health.actions.cashClosed.description',
      ctaLabelKey: 'dashboardAnalytics.health.actions.cashClosed.cta',
      ctaHref: paths.dashboard.cash.root,
    });
  }

  const stuckOnlineOrders = params.onlineOrders.filter((order) => {
    if (order.status !== 'pending' || !order.createdAt) return false;
    const created = dayjs(order.createdAt);
    return created.isValid() && now.diff(created, 'minute') >= STUCK_ORDER_MINUTES;
  });

  if (stuckOnlineOrders.length > 0) {
    actions.push({
      id: 'stuck_online_orders',
      severity: 'critical',
      titleKey: 'dashboardAnalytics.health.actions.stuckOrders.title',
      descriptionKey: 'dashboardAnalytics.health.actions.stuckOrders.description',
      params: { count: stuckOnlineOrders.length, minutes: STUCK_ORDER_MINUTES },
      count: stuckOnlineOrders.length,
      ctaLabelKey: 'dashboardAnalytics.health.actions.stuckOrders.cta',
      ctaHref: paths.dashboard.pos.onlineOrders,
    });
  }

  if (params.lowStock.length > 0) {
    const outOfStockCount = params.lowStock.filter((i) => i.currentStock <= 0).length;
    actions.push({
      id: 'low_stock_products',
      severity: outOfStockCount > 0 ? 'critical' : 'warning',
      titleKey: 'dashboardAnalytics.health.actions.lowStock.title',
      descriptionKey: 'dashboardAnalytics.health.actions.lowStock.description',
      params: { count: params.lowStock.length, zeroCount: outOfStockCount },
      count: params.lowStock.length,
      ctaLabelKey: 'dashboardAnalytics.health.actions.lowStock.cta',
      ctaHref: paths.dashboard.batches.create,
    });
  }

  if (params.expiringBatches.length > 0) {
    const expiredCount = params.expiringBatches.filter((b) => b.daysUntilExpiry <= 0).length;
    actions.push({
      id: 'expiring_batches',
      severity: expiredCount > 0 ? 'critical' : 'warning',
      titleKey: 'dashboardAnalytics.health.actions.expiringBatches.title',
      descriptionKey: 'dashboardAnalytics.health.actions.expiringBatches.description',
      params: { count: params.expiringBatches.length, expiredCount },
      count: params.expiringBatches.length,
      ctaLabelKey: 'dashboardAnalytics.health.actions.expiringBatches.cta',
      ctaHref: paths.dashboard.batches.list,
    });
  }

  if (params.incompleteRecipesCount && params.incompleteRecipesCount > 0) {
    actions.push({
      id: 'incomplete_recipes',
      severity: 'warning',
      titleKey: 'dashboardAnalytics.health.actions.incompleteRecipes.title',
      descriptionKey: 'dashboardAnalytics.health.actions.incompleteRecipes.description',
      params: { count: params.incompleteRecipesCount },
      count: params.incompleteRecipesCount,
      ctaLabelKey: 'dashboardAnalytics.health.actions.incompleteRecipes.cta',
      ctaHref: paths.dashboard.products.list,
    });
  }

  if (params.payablesOverdue > 0 || params.receivablesOverdue > 0) {
    actions.push({
      id: 'overdue_obligations',
      severity: 'warning',
      titleKey: 'dashboardAnalytics.health.actions.overdueObligations.title',
      descriptionKey: 'dashboardAnalytics.health.actions.overdueObligations.description',
      ctaLabelKey: 'dashboardAnalytics.health.actions.overdueObligations.cta',
      ctaHref: paths.dashboard.cash.payables,
    });
  }

  if (
    params.utmSummary &&
    params.utmSummary.totalDigitalOrders > 0 &&
    params.utmSummary.ordersWithUtm === 0
  ) {
    actions.push({
      id: 'missing_utm',
      severity: 'warning',
      titleKey: 'dashboardAnalytics.health.actions.missingUtm.title',
      descriptionKey: 'dashboardAnalytics.health.actions.missingUtm.description',
      params: { total: params.utmSummary.totalDigitalOrders },
      count: params.utmSummary.totalDigitalOrders,
      ctaLabelKey: 'dashboardAnalytics.health.actions.missingUtm.cta',
      ctaHref: `${paths.dashboard.general.salesFinance}#utm-origin`,
    });
  }

  actions.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const criticalCount = actions.filter((a) => a.severity === 'critical').length;
  const warningCount = actions.filter((a) => a.severity === 'warning').length;

  let status: OverallHealthStatus = 'healthy';
  let summaryKey = 'dashboardAnalytics.health.status.healthySummary';

  if (criticalCount > 0) {
    status = 'critical';
    summaryKey = 'dashboardAnalytics.health.status.criticalSummary';
  } else if (warningCount > 0) {
    status = 'attention';
    summaryKey = 'dashboardAnalytics.health.status.attentionSummary';
  }

  return {
    status,
    summaryKey,
    criticalCount,
    warningCount,
    actions,
  };
}
