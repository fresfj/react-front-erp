
import dayjs from 'dayjs';
import { useMemo, useState, useCallback } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Avatar from '@mui/material/Avatar';
import Divider from '@mui/material/Divider';
import TableRow from '@mui/material/TableRow';
import { useTheme } from '@mui/material/styles';
import Grid from '@mui/material/Unstable_Grid2';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';
import LinearProgress from '@mui/material/LinearProgress';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';
import { varAlpha, stylesMode } from 'src/theme/styles';
import { DashboardContent } from 'src/layouts/dashboard';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { useDateRangePicker } from 'src/components/custom-date-range-picker';
import { Chart, useChart, ChartSelect, ChartLegends } from 'src/components/chart';
import {
  PeriodFilterBar,
  resolvePeriodBounds,
  isIsoInPeriodBounds,
  type DateFilterPreset,
  DASHBOARD_PERIOD_PRESETS,
} from 'src/components/period-filter';

import { computeCmvDrift } from 'src/sections/overview/erp/cmv-drift';
import { calculateDreReport } from 'src/sections/cash/cash-calculator';
import { AppCurrentDownload } from 'src/sections/overview/app/app-current-download';
import { laborCostPercent, sumPayrollPayables } from 'src/sections/cash/managerial-kpis';
import { buildAccrualDre, isDateOnlyInPeriodBounds } from 'src/sections/cash/accrual-dre';
import { BankingBalanceStatistics } from 'src/sections/overview/banking/banking-balance-statistics';

import { useAuthContext } from 'src/auth/hooks';

import { ScopeChip } from '../components/scope-chip';
import { ErpKpiCard } from '../components/erp-kpi-card';
import { computeUtmAttribution } from '../utm-analytics';
import { useErpDashboardData } from '../use-erp-dashboard-data';
import { computeChannelBreakdown4Way } from '../channel-analytics';
import { UtmAttributionCard } from '../components/utm-attribution-card';
import { ErpNfceOverviewCard } from '../components/erp-nfce-overview-card';
import { computeProductSalesPerformance } from '../product-sales-analytics';
import { ActionableEmptyState } from '../components/actionable-empty-state';
import { ErpDashboardSkeleton } from '../components/erp-dashboard-skeleton';
import { PeriodComparisonChart } from '../components/period-comparison-chart';
import { ProductSalesTableCard } from '../components/product-sales-table-card';
import {
  calcGrowthPercent,
  computeFiscalSummary,
  computeOnlineOrderFunnel,
  computeCashFlowObligations,
  resolvePreviousPeriodBounds,
  computeTodayAndMonthForecast,
  computeTopIdentifiedCustomers,
} from '../erp-analytics';

import type { DerivedSaleChannel } from '../channel-analytics';

// ----------------------------------------------------------------------

const RANK_COLORS: Array<'warning' | 'info' | 'secondary' | 'default'> = [
  'warning',
  'info',
  'secondary',
  'default',
];

export function OverviewSalesFinanceView() {
  const { user } = useAuthContext();
  const theme = useTheme();
  const { t } = useTranslate('common');

  const enterpriseId = user?.enterpriseId as string | undefined;

  const [preset, setPreset] = useState<DateFilterPreset>('30d');
  const rangePicker = useDateRangePicker(dayjs().subtract(29, 'day'), dayjs());
  const [channelMetric, setChannelMetric] = useState<'Receita (R$)' | 'Pedidos (Qtd)'>(
    'Receita (R$)'
  );

  const { data, loading, refreshing, lastUpdatedAt, refresh } = useErpDashboardData(enterpriseId);
  const { sales, products, payables, receivables, customers, onlineOrders, onlineStoreSlug } = data;

  const channelLabel = useCallback(
    (channel: DerivedSaleChannel): string => {
      const fallbacks: Record<DerivedSaleChannel, string> = {
        pos: 'PDV / Loja Física',
        table: 'Mesas / Salão',
        online_catalog: 'Cardápio Digital',
        order_manager: 'Gestor / WhatsApp',
      };
      return t(`dashboardAnalytics.channels.${channel}`, { defaultValue: fallbacks[channel] });
    },
    [t]
  );

  const bounds = useMemo(
    () => resolvePeriodBounds(preset, rangePicker.startDate, rangePicker.endDate),
    [preset, rangePicker.startDate, rangePicker.endDate]
  );

  const prevBounds = useMemo(
    () => resolvePreviousPeriodBounds(preset, bounds),
    [bounds, preset]
  );

  const filteredSales = useMemo(
    () =>
      sales.filter((s) => {
        if (!s.createdAt) return preset === 'all';
        return isIsoInPeriodBounds(s.createdAt, bounds);
      }),
    [bounds, preset, sales]
  );

  const accrual = useMemo(
    () => buildAccrualDre({ sales, payables, bounds }),
    [bounds, payables, sales]
  );

  const prevAccrual = useMemo(
    () => (prevBounds ? buildAccrualDre({ sales, payables, bounds: prevBounds }) : null),
    [payables, prevBounds, sales]
  );

  const dre = useMemo(() => calculateDreReport({ sales: filteredSales }), [filteredSales]);

  const channels4Way = useMemo(
    () => computeChannelBreakdown4Way({ sales, onlineOrders, bounds }),
    [bounds, onlineOrders, sales]
  );

  const prevChannels4Way = useMemo(
    () =>
      prevBounds
        ? computeChannelBreakdown4Way({ sales, onlineOrders, bounds: prevBounds })
        : null,
    [onlineOrders, prevBounds, sales]
  );

  const productPerf = useMemo(
    () => computeProductSalesPerformance({ sales, products, bounds }),
    [bounds, products, sales]
  );

  const utmSummary = useMemo(
    () => computeUtmAttribution({ onlineOrders, bounds }),
    [bounds, onlineOrders]
  );

  const fiscal = useMemo(() => computeFiscalSummary(sales, bounds), [bounds, sales]);
  const funnel = useMemo(
    () => computeOnlineOrderFunnel(onlineOrders, bounds),
    [bounds, onlineOrders]
  );
  const forecast = useMemo(
    () => computeTodayAndMonthForecast({ sales, payables }),
    [payables, sales]
  );
  const topCustomers = useMemo(
    () => computeTopIdentifiedCustomers(sales, customers, bounds, 8),
    [bounds, customers, sales]
  );
  const obligations = useMemo(
    () => computeCashFlowObligations({ payables, receivables, bounds }),
    [bounds, payables, receivables]
  );

  const completedInBounds = useMemo(
    () =>
      sales.filter(
        (sale) => sale.status === 'completed' && isIsoInPeriodBounds(sale.createdAt, bounds)
      ),
    [bounds, sales]
  );

  const payrollAmount = useMemo(
    () =>
      sumPayrollPayables(payables, bounds, (dateOnly) =>
        isDateOnlyInPeriodBounds(dateOnly, bounds)
      ),
    [bounds, payables]
  );

  const laborPercent = useMemo(
    () => laborCostPercent(payrollAmount, accrual.netRevenue),
    [accrual.netRevenue, payrollAmount]
  );

  const cmvDrift = useMemo(() => {
    const lines = completedInBounds.flatMap((sale) =>
      (sale.items || [])
        .filter((item) => Boolean(item.productId))
        .map((item) => ({ productId: item.productId, qty: Number(item.qty) || 0 }))
    );
    const realTotalCost = completedInBounds.reduce(
      (sum, sale) => sum + (Number(sale.totalCost) || 0),
      0
    );
    const costByProductId: Record<string, number> = {};
    products.forEach((product) => {
      if (typeof product.costPrice === 'number') {
        costByProductId[product.id] = product.costPrice;
      }
    });
    return computeCmvDrift({ lines, realTotalCost, costByProductId });
  }, [completedInBounds, products]);

  // Sparkline series
  const dailyCats = useMemo(
    () => (accrual.dailySeries.length ? accrual.dailySeries.map((d) => d.date.slice(5)) : ['—']),
    [accrual.dailySeries]
  );
  const revenueSpark = useMemo(
    () => (accrual.dailySeries.length ? accrual.dailySeries.map((d) => Math.round(d.revenue)) : [0]),
    [accrual.dailySeries]
  );
  const cogsSpark = useMemo(
    () => (accrual.dailySeries.length ? accrual.dailySeries.map((d) => Math.round(d.cogs)) : [0]),
    [accrual.dailySeries]
  );
  const expenseSpark = useMemo(
    () =>
      accrual.dailySeries.length
        ? accrual.dailySeries.map((d) => Math.round(d.operatingExpenses))
        : [0],
    [accrual.dailySeries]
  );
  const profitSpark = useMemo(
    () =>
      accrual.dailySeries.length ? accrual.dailySeries.map((d) => Math.round(d.netProfit)) : [0],
    [accrual.dailySeries]
  );
  const ordersSpark = useMemo(
    () =>
      channels4Way.dailySeries.length
        ? channels4Way.dailySeries.map(
            (d) => d.posCount + d.tableCount + d.onlineCatalogCount + d.orderManagerCount
          )
        : [0],
    [channels4Way.dailySeries]
  );

  // 4-Channel Area Chart
  const channelChartCategories = useMemo(
    () =>
      channels4Way.dailySeries.length
        ? channels4Way.dailySeries.map((d) => d.date.slice(5))
        : ['—'],
    [channels4Way.dailySeries]
  );

  const channelChartSeries = useMemo(() => {
    const empty = [0];
    if (channelMetric === 'Pedidos (Qtd)') {
      return [
        {
          name: channelLabel('pos'),
          data: channels4Way.dailySeries.length
            ? channels4Way.dailySeries.map((d) => d.posCount)
            : empty,
        },
        {
          name: channelLabel('table'),
          data: channels4Way.dailySeries.length
            ? channels4Way.dailySeries.map((d) => d.tableCount)
            : empty,
        },
        {
          name: channelLabel('online_catalog'),
          data: channels4Way.dailySeries.length
            ? channels4Way.dailySeries.map((d) => d.onlineCatalogCount)
            : empty,
        },
        {
          name: channelLabel('order_manager'),
          data: channels4Way.dailySeries.length
            ? channels4Way.dailySeries.map((d) => d.orderManagerCount)
            : empty,
        },
      ];
    }
    return [
      {
        name: channelLabel('pos'),
        data: channels4Way.dailySeries.length
          ? channels4Way.dailySeries.map((d) => Math.round(d.posRevenue))
          : empty,
      },
      {
        name: channelLabel('table'),
        data: channels4Way.dailySeries.length
          ? channels4Way.dailySeries.map((d) => Math.round(d.tableRevenue))
          : empty,
      },
      {
        name: channelLabel('online_catalog'),
        data: channels4Way.dailySeries.length
          ? channels4Way.dailySeries.map((d) => Math.round(d.onlineCatalogRevenue))
          : empty,
      },
      {
        name: channelLabel('order_manager'),
        data: channels4Way.dailySeries.length
          ? channels4Way.dailySeries.map((d) => Math.round(d.orderManagerRevenue))
          : empty,
      },
    ];
  }, [channelLabel, channelMetric, channels4Way.dailySeries]);

  const channelChartOptions = useChart({
    colors: [
      theme.palette.primary.main,
      theme.palette.warning.main,
      theme.palette.info.main,
      theme.palette.secondary.main,
    ],
    xaxis: { categories: channelChartCategories },
    tooltip: {
      y: {
        formatter: (value: number) =>
          channelMetric === 'Pedidos (Qtd)' ? `${fNumber(value)} pedidos` : fCurrency(value),
      },
    },
  });

  // Payment methods donut
  const paymentChartSeries = useMemo(() => {
    const m = dre.byMethod;
    const entries = [
      { label: 'PIX', value: m.pix },
      { label: 'Dinheiro', value: m.cash },
      { label: 'Crédito', value: m.credit_card },
      { label: 'Débito', value: m.debit_card },
      { label: 'Crediário / Fiado', value: m.credit_tab },
    ].filter((e) => e.value > 0);
    return entries.length ? entries : [{ label: 'Sem vendas no período', value: 1 }];
  }, [dre.byMethod]);

  // Financial Balance Bar Chart
  const balanceStatisticsChart = useMemo(
    () => ({
      colors: [
        theme.vars.palette.primary.dark,
        theme.vars.palette.warning.main,
        theme.vars.palette.error.main,
        theme.vars.palette.info.main,
      ],
      series: [
        {
          name: 'Diário',
          categories: dailyCats,
          data: [
            { name: 'Receita', data: revenueSpark },
            { name: 'CMV', data: cogsSpark },
            { name: 'Despesas', data: expenseSpark },
            { name: 'Lucro Líquido', data: profitSpark },
          ],
        },
      ],
    }),
    [cogsSpark, dailyCats, expenseSpark, profitSpark, revenueSpark, theme.vars.palette]
  );

  // Expenses by Category Donut
  const expenseChartSeries = useMemo(() => {
    const categoryFallbacks: Record<string, string> = {
      utilities_power: 'Luz / Energia',
      utilities_internet: 'Internet',
      rent: 'Aluguel',
      supplier: 'Fornecedor',
      tax: 'Impostos',
      subscription: 'Assinatura / Plano',
      payroll: 'Folha / Salários',
      other: 'Outros',
    };
    return accrual.expenseLines.map((line) => ({
      label: t(`finance.categories.${line.category}`, {
        defaultValue: categoryFallbacks[line.category] ?? line.category,
      }),
      value: line.amount,
    }));
  }, [accrual.expenseLines, t]);

  const revenueGrowth = prevAccrual
    ? calcGrowthPercent(accrual.netRevenue, prevAccrual.netRevenue)
    : null;
  const ordersGrowth = prevChannels4Way
    ? calcGrowthPercent(channels4Way.totalOrders, prevChannels4Way.totalOrders)
    : null;
  const ticketGrowth = prevChannels4Way
    ? calcGrowthPercent(channels4Way.avgTicket, prevChannels4Way.avgTicket)
    : null;
  const discountsGrowth = prevChannels4Way
    ? calcGrowthPercent(
        channels4Way.totalDiscountAndCoupons,
        prevChannels4Way.totalDiscountAndCoupons
      )
    : null;
  const cogsGrowth = prevAccrual ? calcGrowthPercent(accrual.cogs, prevAccrual.cogs) : null;
  const grossMarginGrowth = prevAccrual
    ? calcGrowthPercent(accrual.grossMarginPercent, prevAccrual.grossMarginPercent)
    : null;
  const expenseGrowth = prevAccrual
    ? calcGrowthPercent(accrual.operatingExpenses, prevAccrual.operatingExpenses)
    : null;
  const profitGrowth = prevAccrual
    ? calcGrowthPercent(accrual.netProfit, prevAccrual.netProfit)
    : null;

  return (
    <DashboardContent maxWidth="xl">
      <CustomBreadcrumbs
        heading="Vendas & Financeiro"
        links={[
          { name: 'Visão Geral', href: paths.dashboard.root },
          { name: 'Vendas & Financeiro' },
        ]}
        action={
          <Stack direction="row" spacing={1}>
            <Button
              component={RouterLink}
              href={paths.dashboard.cash.dre}
              variant="soft"
              color="primary"
              startIcon={<Iconify icon="solar:document-text-bold" />}
            >
              DRE Detalhado
            </Button>
            <Button
              component={RouterLink}
              href={paths.dashboard.pos.checkout}
              variant="contained"
              startIcon={<Iconify icon="solar:cart-large-2-bold" />}
            >
              Abrir PDV
            </Button>
          </Stack>
        }
        sx={{ mb: 3 }}
      />

      <PeriodFilterBar
        preset={preset}
        onPresetChange={setPreset}
        rangePicker={rangePicker}
        presets={DASHBOARD_PERIOD_PRESETS}
        maxRangeDays={31}
        onRefresh={refresh}
        refreshing={refreshing}
        lastUpdatedAt={lastUpdatedAt}
        title="Filtro de período — Vendas, Canais, Origem (UTM), Fiscal e Financeiro"
      />

      {loading ? (
        <ErpDashboardSkeleton />
      ) : (
        <Grid container spacing={3}>
          {/* Faixa 1: Raio-X Hoje, Mês Atual, Prévia de Crescimento e Fiscal */}
          <Grid xs={12} sm={6} md={3}>
            <Card
              sx={{
                p: 3,
                height: 1,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                bgcolor: varAlpha(theme.vars.palette.primary.mainChannel, 0.08),
                border: `1px solid ${varAlpha(theme.vars.palette.primary.mainChannel, 0.2)}`,
                [stylesMode.dark]: {
                  bgcolor: varAlpha(theme.vars.palette.primary.mainChannel, 0.14),
                },
              }}
            >
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 1.5 }}>
                <Typography
                  variant="subtitle2"
                  noWrap
                  sx={{
                    color: 'primary.darker',
                    [stylesMode.dark]: { color: 'primary.lighter' },
                  }}
                >
                  Vendas Hoje
                </Typography>
                <Iconify icon="solar:sun-2-bold-duotone" width={26} sx={{ color: 'primary.main', flexShrink: 0 }} />
              </Stack>
              <Typography variant="h3" noWrap sx={{ mb: 0.5 }}>
                {fCurrency(forecast.todayRevenue)}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap>
                {forecast.todaySalesCount} venda(s) • Lucro est.: {fCurrency(forecast.todayNetProfit)}
              </Typography>
            </Card>
          </Grid>

          <Grid xs={12} sm={6} md={3}>
            <Card
              sx={{
                p: 3,
                height: 1,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                bgcolor: varAlpha(theme.vars.palette.info.mainChannel, 0.08),
                border: `1px solid ${varAlpha(theme.vars.palette.info.mainChannel, 0.2)}`,
                [stylesMode.dark]: {
                  bgcolor: varAlpha(theme.vars.palette.info.mainChannel, 0.14),
                },
              }}
            >
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 1.5 }}>
                <Typography
                  variant="subtitle2"
                  noWrap
                  sx={{
                    color: 'info.darker',
                    [stylesMode.dark]: { color: 'info.lighter' },
                  }}
                >
                  Acumulado no Mês
                </Typography>
                <Iconify icon="solar:calendar-bold-duotone" width={26} sx={{ color: 'info.main', flexShrink: 0 }} />
              </Stack>
              <Typography variant="h3" noWrap sx={{ mb: 0.5 }}>
                {fCurrency(forecast.monthRevenue)}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap>
                Dia {forecast.daysElapsedInMonth}/{forecast.daysInMonth} • Lucro:{' '}
                {fCurrency(forecast.monthNetProfit)}
              </Typography>
            </Card>
          </Grid>

          <Grid xs={12} sm={6} md={3}>
            <Card
              sx={{
                p: 3,
                height: 1,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                bgcolor: varAlpha(theme.vars.palette.success.mainChannel, 0.08),
                border: `1px solid ${varAlpha(theme.vars.palette.success.mainChannel, 0.2)}`,
                [stylesMode.dark]: {
                  bgcolor: varAlpha(theme.vars.palette.success.mainChannel, 0.14),
                },
              }}
            >
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 1.5 }}>
                <Typography
                  variant="subtitle2"
                  noWrap
                  sx={{
                    color: 'success.darker',
                    [stylesMode.dark]: { color: 'success.lighter' },
                  }}
                >
                  Prévia do Mês
                </Typography>
                <Iconify icon="solar:graph-up-bold-duotone" width={26} sx={{ color: 'success.main', flexShrink: 0 }} />
              </Stack>
              <Typography variant="h3" noWrap sx={{ mb: 0.5 }}>
                {fCurrency(forecast.projectedMonthRevenue)}
              </Typography>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
                <Label
                  color={forecast.projectedGrowthPercent >= 0 ? 'success' : 'error'}
                  variant="soft"
                  sx={{ flexShrink: 0 }}
                >
                  {forecast.projectedGrowthPercent >= 0 ? '+' : ''}
                  {fPercent(forecast.projectedGrowthPercent)}
                </Label>
                <Typography variant="caption" color="text.secondary" noWrap>
                  vs mês anterior ({fCurrency(forecast.prevMonthRevenue)})
                </Typography>
              </Stack>
            </Card>
          </Grid>

          <Grid xs={12} sm={6} md={3}>
            <Card
              sx={{
                p: 3,
                height: 1,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                bgcolor: varAlpha(theme.vars.palette.warning.mainChannel, 0.08),
                border: `1px solid ${varAlpha(theme.vars.palette.warning.mainChannel, 0.2)}`,
                [stylesMode.dark]: {
                  bgcolor: varAlpha(theme.vars.palette.warning.mainChannel, 0.14),
                },
              }}
            >
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 1.5 }}>
                <Typography
                  variant="subtitle2"
                  noWrap
                  sx={{
                    color: 'warning.darker',
                    [stylesMode.dark]: { color: 'warning.lighter' },
                  }}
                >
                  Fiscal (NFC-e)
                </Typography>
                <Iconify icon="solar:bill-check-bold-duotone" width={26} sx={{ color: 'warning.main', flexShrink: 0 }} />
              </Stack>
              <Typography variant="h3" noWrap sx={{ mb: 0.5 }}>
                {fPercent(fiscal.compliancePercent)}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap>
                {fiscal.authorizedCount} emitidas ({fCurrency(fiscal.authorizedTotal)}) •{' '}
                {fiscal.pendingCount} pendentes
              </Typography>
            </Card>
          </Grid>

          {/* Faixa 2: 6 KPIs Principais de Vendas & Margem (2 linhas × 3 cards) */}
          <Grid xs={12} sm={6} md={4}>
            <ErpKpiCard
              title="Faturamento"
              scope="all_channels"
              value={fCurrency(accrual.netRevenue)}
              percent={revenueGrowth}
              subtitle={`${channels4Way.totalOrders} pedidos concluídos no período`}
              chart={{
                colors: [theme.palette.primary.light, theme.palette.primary.main],
                categories: dailyCats,
                series: revenueSpark,
              }}
            />
          </Grid>

          <Grid xs={12} sm={6} md={4}>
            <ErpKpiCard
              title="Pedidos"
              scope="all_channels"
              value={fNumber(channels4Way.totalOrders)}
              percent={ordersGrowth}
              subtitle={`${fNumber(channels4Way.totalItems)} itens vendidos no total`}
              chartType="bar"
              chart={{
                colors: [theme.palette.info.light, theme.palette.info.main],
                categories: channelChartCategories,
                series: ordersSpark,
              }}
            />
          </Grid>

          <Grid xs={12} sm={6} md={4}>
            <ErpKpiCard
              title="Ticket Médio"
              scope="all_channels"
              value={fCurrency(channels4Way.avgTicket)}
              percent={ticketGrowth}
              subtitle={`PDV ${fCurrency(channels4Way.byChannel.pos.avgTicket)} • Digital ${fCurrency(channels4Way.byChannel.online_catalog.avgTicket)}`}
              chart={{
                colors: [theme.palette.secondary.light, theme.palette.secondary.main],
                categories: dailyCats,
                series: revenueSpark,
              }}
            />
          </Grid>

          <Grid xs={12} sm={6} md={4}>
            <ErpKpiCard
              title="Descontos & Cupons"
              scope="all_channels"
              value={fCurrency(channels4Way.totalDiscountAndCoupons)}
              percent={discountsGrowth}
              subtitle={
                channels4Way.totalDiscountAndCoupons > 0
                  ? 'Soma de descontos aplicados e cupons no período'
                  : 'Nenhum desconto ou cupom concedido no período'
              }
              chartType="bar"
              chart={{
                colors: [theme.palette.warning.light, theme.palette.warning.main],
                categories: dailyCats,
                series: expenseSpark,
              }}
            />
          </Grid>

          <Grid xs={12} sm={6} md={4}>
            <ErpKpiCard
              title="CMV Estimado"
              scope="all_channels"
              value={fCurrency(accrual.cogs)}
              percent={cogsGrowth}
              subtitle={`Custo de mercadorias vendidas (${accrual.netRevenue > 0 ? fPercent((accrual.cogs / accrual.netRevenue) * 100) : '0%'} da receita)`}
              chart={{
                colors: [theme.palette.error.light, theme.palette.error.main],
                categories: dailyCats,
                series: cogsSpark,
              }}
            />
          </Grid>

          <Grid xs={12} sm={6} md={4}>
            <ErpKpiCard
              title="Margem Bruta"
              scope="all_channels"
              value={fPercent(accrual.grossMarginPercent)}
              percent={grossMarginGrowth}
              subtitle={`Lucro bruto: ${fCurrency(accrual.grossProfit)}`}
              chart={{
                colors: [theme.palette.success.light, theme.palette.success.main],
                categories: dailyCats,
                series: profitSpark,
              }}
            />
          </Grid>

          {/* Faixa 3: Evolução Comparativa (Atual × Período Anterior Tracejado + Dia/Semana/Mês) */}
          <Grid xs={12}>
            <PeriodComparisonChart
              sales={sales}
              currentBounds={bounds}
              previousBounds={prevBounds}
            />
          </Grid>

          {/* Faixa 4: Quebra Obrigatória por 4 Canais (Gráfico + Tabela Margem/Share) */}
          <Grid xs={12} lg={7}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column' }}>
              <CardHeader
                title={
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <span>Vendas por Canal (4 Canais)</span>
                    <ScopeChip scope="all_channels" />
                  </Stack>
                }
                subheader={`PDV ${fPercent(channels4Way.byChannel.pos.revenueSharePercent)} • Mesas ${fPercent(channels4Way.byChannel.table.revenueSharePercent)} • Digital ${fPercent(channels4Way.byChannel.online_catalog.revenueSharePercent)} • Gestor ${fPercent(channels4Way.byChannel.order_manager.revenueSharePercent)}`}
                action={
                  <ChartSelect
                    options={['Receita (R$)', 'Pedidos (Qtd)']}
                    value={channelMetric}
                    onChange={(val) => setChannelMetric(val as 'Receita (R$)' | 'Pedidos (Qtd)')}
                  />
                }
                sx={{ mb: 2 }}
              />

              <ChartLegends
                colors={channelChartOptions?.colors}
                labels={[
                  channelLabel('pos'),
                  channelLabel('table'),
                  channelLabel('online_catalog'),
                  channelLabel('order_manager'),
                ]}
                values={
                  channelMetric === 'Pedidos (Qtd)'
                    ? [
                        `${channels4Way.byChannel.pos.ordersCount} ped.`,
                        `${channels4Way.byChannel.table.ordersCount} mesas`,
                        `${channels4Way.byChannel.online_catalog.ordersCount} ped.`,
                        `${channels4Way.byChannel.order_manager.ordersCount} ped.`,
                      ]
                    : [
                        fCurrency(channels4Way.byChannel.pos.revenue),
                        fCurrency(channels4Way.byChannel.table.revenue),
                        fCurrency(channels4Way.byChannel.online_catalog.revenue),
                        fCurrency(channels4Way.byChannel.order_manager.revenue),
                      ]
                }
                sx={{ px: 3, gap: 2 }}
              />

              <Box sx={{ flexGrow: 1, display: 'flex', alignItems: 'center' }}>
                <Chart
                  type="area"
                  series={channelChartSeries}
                  options={channelChartOptions}
                  height={300}
                  sx={{ width: 1, py: 2, pl: 1, pr: 2.5 }}
                />
              </Box>
            </Card>
          </Grid>

          <Grid xs={12} lg={5}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column' }}>
              <CardHeader
                title={
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <span>Margem & Share por Canal</span>
                    <ScopeChip scope="all_channels" />
                  </Stack>
                }
                subheader="Receita, pedidos, ticket médio, CMV e margem bruta"
                sx={{ mb: 1 }}
              />
              <Scrollbar>
                <Table sx={{ minWidth: 460 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Canal</TableCell>
                      <TableCell align="right">Ped.</TableCell>
                      <TableCell align="right">Receita</TableCell>
                      <TableCell align="right">Ticket</TableCell>
                      <TableCell align="right">Margem</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {channels4Way.ordered.map((row) => (
                      <TableRow key={row.channel}>
                        <TableCell>
                          <ListItemText
                            primary={channelLabel(row.channel)}
                            secondary={`Share: ${fPercent(row.revenueSharePercent)} • CMV ${fCurrency(row.cogs)}`}
                            primaryTypographyProps={{ variant: 'subtitle2' }}
                            secondaryTypographyProps={{ variant: 'caption' }}
                          />
                        </TableCell>
                        <TableCell align="right">{fNumber(row.ordersCount)}</TableCell>
                        <TableCell align="right">{fCurrency(row.revenue)}</TableCell>
                        <TableCell align="right">{fCurrency(row.avgTicket)}</TableCell>
                        <TableCell align="right">
                          {row.marginPercent === null ? (
                            '—'
                          ) : (
                            <Label
                              variant="soft"
                              color={row.marginPercent >= 30 ? 'success' : 'warning'}
                            >
                              {fPercent(row.marginPercent)}
                            </Label>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Scrollbar>
            </Card>
          </Grid>

          {/* Faixa 5: Origem & Campanhas (UTM) */}
          <Grid xs={12}>
            <UtmAttributionCard summary={utmSummary} storeSlug={onlineStoreSlug} />
          </Grid>

          {/* Faixa 6: Tabela Completa de Vendas por Produto (Paginada, Ordenável, CSV/XLSX) */}
          <Grid xs={12}>
            <ProductSalesTableCard rows={productPerf.rows} groupTotals={productPerf.byGroup} />
          </Grid>

          {/* Faixa 7a: Indicadores Financeiros Avançados (Despesas, Lucro Líquido, Folha, CMV Drift) */}
          <Grid xs={12} sm={6} lg={3}>
            <ErpKpiCard
              title="Despesas Operacionais"
              scope="financial_accrual"
              value={fCurrency(accrual.operatingExpenses)}
              percent={expenseGrowth}
              subtitle={
                accrual.salesFees > 0
                  ? `Taxas de cartão/venda: ${fCurrency(accrual.salesFees)}`
                  : 'Contas a pagar por competência'
              }
              chartType="bar"
              chart={{
                colors: [theme.palette.error.light, theme.palette.error.main],
                categories: dailyCats,
                series: expenseSpark,
              }}
            />
          </Grid>

          <Grid xs={12} sm={6} lg={3}>
            <ErpKpiCard
              title="Lucro Líquido Estimado"
              scope="financial_accrual"
              value={fCurrency(accrual.netProfit)}
              percent={profitGrowth}
              subtitle={`Margem líquida: ${accrual.netMarginPercent}%`}
              chart={{
                colors: [theme.palette.info.light, theme.palette.info.main],
                categories: dailyCats,
                series: profitSpark,
              }}
            />
          </Grid>

          <Grid xs={12} sm={6} lg={3}>
            <Card sx={{ p: 3, height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                <Typography variant="subtitle2" color="text.secondary">
                  {t('kpi.laborCostPercent', { defaultValue: 'Peso da folha' })}
                </Typography>
                <ScopeChip scope="financial_accrual" />
              </Stack>
              <Typography variant="h4" sx={{ my: 1 }}>
                {laborPercent === null ? '—' : fPercent(laborPercent)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Folha: {fCurrency(payrollAmount)} • Receita líquida:{' '}
                {fCurrency(accrual.netRevenue)}
              </Typography>
            </Card>
          </Grid>

          <Grid xs={12} sm={6} lg={3}>
            <Card sx={{ p: 3, height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                <Typography variant="subtitle2" color="text.secondary">
                  {t('kpi.cmvDrift', { defaultValue: 'CMV teórico × real' })}
                </Typography>
                {cmvDrift.alert ? (
                  <Label variant="soft" color="error">
                    Alerta
                  </Label>
                ) : (
                  <ScopeChip scope="all_channels" />
                )}
              </Stack>
              <Typography variant="h4" sx={{ my: 1 }}>
                {cmvDrift.varPct === null ? '—' : fPercent(cmvDrift.varPct * 100)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Teórico: {fCurrency(cmvDrift.theoretical)} • Real: {fCurrency(cmvDrift.real)}
              </Typography>
            </Card>
          </Grid>

          {/* Faixa 7b: Raio-X Financeiro Diário + Formas de Pagamento */}
          <Grid xs={12} lg={7}>
            <BankingBalanceStatistics
              title="Raio-X Financeiro Diário"
              subheader="Competência financeira — Receita × CMV × Despesas × Lucro Líquido"
              chart={balanceStatisticsChart}
              sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
            />
          </Grid>

          <Grid xs={12} lg={5}>
            <AppCurrentDownload
              title="Formas de Pagamento"
              subheader={`Todas as plataformas — total recebido: ${fCurrency(accrual.netRevenue)}`}
              chart={{ series: paymentChartSeries }}
              sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
            />
          </Grid>

          {/* Faixa 7c: Despesas por Categoria + Contas a Pagar & Receber */}
          <Grid xs={12} lg={5}>
            <AppCurrentDownload
              title="Despesas por Categoria"
              subheader={`Competência financeira — total: ${fCurrency(accrual.operatingExpenses)}`}
              chart={{
                series: expenseChartSeries.length
                  ? expenseChartSeries
                  : [{ label: 'Sem despesas no período', value: 1 }],
              }}
              sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
            />
          </Grid>

          <Grid xs={12} lg={7}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <CardHeader
                title={
                  <Stack direction="row" spacing={1} alignItems="center">
                    <span>Contas a Pagar & Receber</span>
                    <ScopeChip scope="financial_accrual" />
                  </Stack>
                }
                subheader="Obrigações em aberto e vencidas"
                action={
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.cash.payables}
                    size="small"
                    endIcon={<Iconify icon="eva:arrow-ios-forward-fill" width={16} />}
                  >
                    Gerenciar
                  </Button>
                }
              />
              <Stack spacing={2.5} sx={{ p: 3 }}>
                <Box>
                  <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.75 }}>
                    <Typography variant="subtitle2">A Receber em Aberto</Typography>
                    <Typography variant="subtitle2" color="success.main">
                      {fCurrency(obligations.receivablesOpen)}
                    </Typography>
                  </Stack>
                  <LinearProgress
                    variant="determinate"
                    color="success"
                    value={
                      obligations.receivablesOpen + obligations.receivablesReceivedInPeriod > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (obligations.receivablesReceivedInPeriod /
                                (obligations.receivablesOpen +
                                  obligations.receivablesReceivedInPeriod)) *
                                100
                            )
                          )
                        : 0
                    }
                    sx={{ height: 8, borderRadius: 1 }}
                  />
                  <Typography variant="caption" color="text.secondary">
                    Vencidas: {fCurrency(obligations.receivablesOverdue)} • Recebido no período:{' '}
                    {fCurrency(obligations.receivablesReceivedInPeriod)}
                  </Typography>
                </Box>

                <Box>
                  <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.75 }}>
                    <Typography variant="subtitle2">A Pagar em Aberto</Typography>
                    <Typography variant="subtitle2" color="error.main">
                      {fCurrency(obligations.payablesOpen)}
                    </Typography>
                  </Stack>
                  <LinearProgress
                    variant="determinate"
                    color="warning"
                    value={
                      obligations.payablesOpen + obligations.payablesPaidInPeriod > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (obligations.payablesPaidInPeriod /
                                (obligations.payablesOpen + obligations.payablesPaidInPeriod)) *
                                100
                            )
                          )
                        : 0
                    }
                    sx={{ height: 8, borderRadius: 1 }}
                  />
                  <Typography variant="caption" color="text.secondary">
                    Vencidas: {fCurrency(obligations.payablesOverdue)} • Pago no período:{' '}
                    {fCurrency(obligations.payablesPaidInPeriod)}
                  </Typography>
                </Box>
              </Stack>
            </Card>
          </Grid>

          {/* Faixa 7d: Funil Operacional Online + Clientes Identificados */}
          <Grid xs={12} lg={7}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <CardHeader
                title={
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <span>Funil Operacional de Pedidos Online</span>
                    <ScopeChip scope="digital_only" />
                  </Stack>
                }
                subheader={`Taxa de aceite: ${fPercent(funnel.conversionRate)} • Valor bruto digital: ${fCurrency(funnel.totalOnlineOrderValue)}`}
                action={
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.pos.onlineOrders}
                    size="small"
                    variant="soft"
                    color="info"
                    endIcon={<Iconify icon="eva:arrow-ios-forward-fill" width={16} />}
                  >
                    Abrir fila online
                  </Button>
                }
              />
              <Divider sx={{ borderStyle: 'dashed', mt: 2 }} />
              <Box
                display="grid"
                gridTemplateColumns={{ xs: 'repeat(2, 1fr)', sm: 'repeat(5, 1fr)' }}
                sx={{ py: 3, px: 1, textAlign: 'center', my: 'auto' }}
              >
                {[
                  { label: 'Pendentes', value: funnel.pending, color: 'warning.main' },
                  { label: 'Em Preparo', value: funnel.preparing, color: 'info.main' },
                  { label: 'Em Entrega', value: funnel.outForDelivery, color: 'primary.main' },
                  { label: 'Entregues', value: funnel.delivered, color: 'success.main' },
                  {
                    label: 'Cancelados',
                    value: funnel.rejectedOrCancelled,
                    color: 'error.main',
                  },
                ].map((step) => (
                  <Box key={step.label} sx={{ px: 1, py: 1 }}>
                    <Typography variant="h4" sx={{ color: step.color }}>
                      {fNumber(step.value)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap>
                      {step.label}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Card>
          </Grid>

          <Grid xs={12} lg={5}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column' }}>
              <CardHeader
                title={
                  <Stack direction="row" spacing={1} alignItems="center">
                    <span>Clientes Identificados</span>
                    <ScopeChip scope="all_channels" />
                  </Stack>
                }
                subheader="Maiores compradores (exclui vendas anônimas de balcão)"
                action={
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.customers.list}
                    size="small"
                    endIcon={<Iconify icon="eva:arrow-ios-forward-fill" width={16} />}
                  >
                    Clientes
                  </Button>
                }
                sx={{ mb: 2 }}
              />
              {topCustomers.length === 0 ? (
                <ActionableEmptyState
                  title="Nenhum cliente identificado no período"
                  description="Vincule clientes no PDV ou receba pedidos online para acompanhar recorrência."
                  actionLabel="Ver clientes"
                  actionHref={paths.dashboard.customers.list}
                />
              ) : (
                <Scrollbar>
                  <Table sx={{ minWidth: 420 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>Cliente</TableCell>
                        <TableCell align="right">Pedidos</TableCell>
                        <TableCell align="right">Total</TableCell>
                        <TableCell align="right">Rank</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {topCustomers.map((c, idx) => (
                        <TableRow key={c.key}>
                          <TableCell>
                            <Stack direction="row" spacing={1.5} alignItems="center">
                              <Avatar
                                sx={{
                                  width: 36,
                                  height: 36,
                                  bgcolor: varAlpha(theme.vars.palette.primary.mainChannel, 0.16),
                                  color: 'primary.dark',
                                  [stylesMode.dark]: { color: 'primary.light' },
                                }}
                              >
                                {c.customerName.charAt(0).toUpperCase()}
                              </Avatar>
                              <ListItemText
                                primary={c.customerName}
                                secondary={
                                  c.customerPhone
                                    ? `${c.customerPhone} • Ticket ${fCurrency(c.avgTicket)}`
                                    : `Ticket médio ${fCurrency(c.avgTicket)}`
                                }
                                primaryTypographyProps={{ variant: 'subtitle2' }}
                                secondaryTypographyProps={{ variant: 'caption' }}
                              />
                            </Stack>
                          </TableCell>
                          <TableCell align="right">{c.ordersCount}</TableCell>
                          <TableCell align="right">
                            <Typography variant="subtitle2">{fCurrency(c.totalSpent)}</Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Label variant="soft" color={RANK_COLORS[Math.min(idx, 3)]}>
                              #{idx + 1}
                            </Label>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Scrollbar>
              )}
            </Card>
          </Grid>

          {/* Faixa 8: Notas Fiscais Geradas (NFC-e) */}
          <Grid xs={12}>
            <ErpNfceOverviewCard sales={filteredSales} fiscal={fiscal} maxRows={8} />
          </Grid>
        </Grid>
      )}
    </DashboardContent>
  );
}
