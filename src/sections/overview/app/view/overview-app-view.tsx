import type { OnlineOrder } from 'src/api/firestore/online-orders';
import type { DerivedSaleChannel } from 'src/sections/overview/erp/channel-analytics';
import type { ProductPerformanceGroup } from 'src/sections/overview/erp/product-sales-analytics';

import dayjs from 'dayjs';
import { useMemo, useState } from 'react';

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

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fDateTime } from 'src/utils/format-time';
import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';
import { varAlpha, stylesMode } from 'src/theme/styles';
import { DashboardContent } from 'src/layouts/dashboard';
import { SeoIllustration } from 'src/assets/illustrations';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { useDateRangePicker } from 'src/components/custom-date-range-picker';
import {
  PeriodFilterBar,
  resolvePeriodBounds,
  isIsoInPeriodBounds,
  type DateFilterPreset,
  DASHBOARD_PERIOD_PRESETS,
} from 'src/components/period-filter';

import { buildAccrualDre } from 'src/sections/cash/accrual-dre';
import { ScopeChip } from 'src/sections/overview/erp/components/scope-chip';
import { ErpKpiCard } from 'src/sections/overview/erp/components/erp-kpi-card';
import { computeUtmAttribution } from 'src/sections/overview/erp/utm-analytics';
import { computeSystemHealth } from 'src/sections/overview/erp/health-diagnostics';
import { useErpDashboardData } from 'src/sections/overview/erp/use-erp-dashboard-data';
import { SystemHealthCard } from 'src/sections/overview/erp/components/system-health-card';
import { computeProductSalesPerformance } from 'src/sections/overview/erp/product-sales-analytics';
import { ActionableEmptyState } from 'src/sections/overview/erp/components/actionable-empty-state';
import { ErpDashboardSkeleton } from 'src/sections/overview/erp/components/erp-dashboard-skeleton';
import { BankingBalanceStatistics } from 'src/sections/overview/banking/banking-balance-statistics';
import {
  resolveDerivedSaleChannel,
  computeChannelBreakdown4Way,
} from 'src/sections/overview/erp/channel-analytics';
import {
  calcGrowthPercent,
  computeInventoryAlerts,
  computeOnlineOrderFunnel,
  computeCashFlowObligations,
  resolvePreviousPeriodBounds,
  computeTodayAndMonthForecast,
  computeTopIdentifiedCustomers,
} from 'src/sections/overview/erp/erp-analytics';

import { useAuthContext } from 'src/auth/hooks';

import { AppWelcome } from '../app-welcome';
import { AppCurrentDownload } from '../app-current-download';

// ----------------------------------------------------------------------

const CHANNEL_BADGE_COLOR: Record<DerivedSaleChannel, 'default' | 'warning' | 'info' | 'secondary'> = {
  pos: 'default',
  table: 'warning',
  online_catalog: 'info',
  order_manager: 'secondary',
};

const GROUP_COLOR: Record<ProductPerformanceGroup, 'success' | 'info' | 'warning'> = {
  champion: 'success',
  promising: 'info',
  low_result: 'warning',
};

export function OverviewAppView() {
  const { user } = useAuthContext();
  const theme = useTheme();
  const { t } = useTranslate('common');

  const enterpriseId = user?.enterpriseId as string | undefined;

  const [preset, setPreset] = useState<DateFilterPreset>('30d');
  const rangePicker = useDateRangePicker(dayjs().subtract(29, 'day'), dayjs());

  const { data, loading, refreshing, lastUpdatedAt, refresh } = useErpDashboardData(enterpriseId);
  const {
    sales,
    payables,
    receivables,
    customers,
    batches,
    products,
    cashSessions,
    onlineOrders,
  } = data;

  const channelLabel = (channel: DerivedSaleChannel): string => {
    const fallbacks: Record<DerivedSaleChannel, string> = {
      pos: 'PDV / Loja Física',
      table: 'Mesas / Salão',
      online_catalog: 'Cardápio Digital',
      order_manager: 'Gestor / WhatsApp',
    };
    return t(`dashboardAnalytics.channels.${channel}`, { defaultValue: fallbacks[channel] });
  };

  const groupLabel = (group: ProductPerformanceGroup): string => {
    const fallbacks: Record<ProductPerformanceGroup, string> = {
      champion: 'Campeão',
      promising: 'Promissor',
      low_result: 'Pouco resultado',
    };
    return t(`dashboardAnalytics.groups.${group}`, { defaultValue: fallbacks[group] });
  };

  const bounds = useMemo(
    () => resolvePeriodBounds(preset, rangePicker.startDate, rangePicker.endDate),
    [preset, rangePicker.startDate, rangePicker.endDate]
  );

  const prevBounds = useMemo(
    () => resolvePreviousPeriodBounds(preset, bounds),
    [bounds, preset]
  );

  const onlineOrderById = useMemo(() => {
    const map = new Map<string, OnlineOrder>();
    onlineOrders.forEach((o) => map.set(o.id, o));
    return map;
  }, [onlineOrders]);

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
    [sales, payables, bounds]
  );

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

  const onlineFunnel = useMemo(
    () => computeOnlineOrderFunnel(onlineOrders, bounds),
    [bounds, onlineOrders]
  );

  const prevOnlineFunnel = useMemo(
    () => (prevBounds ? computeOnlineOrderFunnel(onlineOrders, prevBounds) : null),
    [onlineOrders, prevBounds]
  );

  const forecast = useMemo(
    () => computeTodayAndMonthForecast({ sales, payables }),
    [payables, sales]
  );

  const productPerformance = useMemo(
    () => computeProductSalesPerformance({ sales, products, bounds }),
    [bounds, products, sales]
  );

  const topProducts = useMemo(() => productPerformance.rows.slice(0, 5), [productPerformance.rows]);

  const topCustomers = useMemo(
    () => computeTopIdentifiedCustomers(sales, customers, bounds, 5),
    [bounds, customers, sales]
  );

  const alerts = useMemo(
    () => computeInventoryAlerts({ products, batches }),
    [batches, products]
  );

  const obligations = useMemo(
    () => computeCashFlowObligations({ payables, receivables, bounds }),
    [bounds, payables, receivables]
  );

  const utmSummary = useMemo(
    () => computeUtmAttribution({ onlineOrders, bounds }),
    [bounds, onlineOrders]
  );

  const healthReport = useMemo(
    () =>
      computeSystemHealth({
        cashSessions,
        onlineOrders,
        lowStock: alerts.lowStock,
        expiringBatches: alerts.expiringBatches,
        payablesOverdue: obligations.payablesOverdue,
        receivablesOverdue: obligations.receivablesOverdue,
        utmSummary,
      }),
    [
      alerts.expiringBatches,
      alerts.lowStock,
      cashSessions,
      obligations.payablesOverdue,
      obligations.receivablesOverdue,
      onlineOrders,
      utmSummary,
    ]
  );

  const dailyCategories = useMemo(
    () =>
      accrual.dailySeries.length ? accrual.dailySeries.map((d) => d.date.slice(5)) : ['—'],
    [accrual.dailySeries]
  );

  const revenueSeries = useMemo(
    () => (accrual.dailySeries.length ? accrual.dailySeries.map((d) => Math.round(d.revenue)) : [0]),
    [accrual.dailySeries]
  );

  const expenseSeries = useMemo(
    () =>
      accrual.dailySeries.length
        ? accrual.dailySeries.map((d) => Math.round(d.operatingExpenses))
        : [0],
    [accrual.dailySeries]
  );

  const netProfitSeries = useMemo(
    () =>
      accrual.dailySeries.length
        ? accrual.dailySeries.map((d) => Math.round(d.netProfit))
        : [0],
    [accrual.dailySeries]
  );

  const ordersDailySeries = useMemo(
    () =>
      channels4Way.dailySeries.length
        ? channels4Way.dailySeries.map(
            (d) => d.posCount + d.tableCount + d.onlineCatalogCount + d.orderManagerCount
          )
        : [0],
    [channels4Way.dailySeries]
  );

  const ordersDailyCats = useMemo(
    () =>
      channels4Way.dailySeries.length
        ? channels4Way.dailySeries.map((d) => d.date.slice(5))
        : ['—'],
    [channels4Way.dailySeries]
  );

  const balanceStatisticsChart = useMemo(
    () => ({
      colors: [
        theme.vars.palette.primary.dark,
        theme.vars.palette.warning.main,
        theme.vars.palette.info.main,
      ],
      series: [
        {
          name: t('overviewKpi.balancePeriod', { defaultValue: 'Período' }),
          categories: dailyCategories,
          data: [
            {
              name: t('overviewKpi.kpiNetRevenue', { defaultValue: 'Receita' }),
              data: revenueSeries,
            },
            {
              name: t('overviewKpi.kpiExpenses', { defaultValue: 'Despesas' }),
              data: expenseSeries,
            },
            {
              name: t('overviewKpi.kpiNetProfit', { defaultValue: 'Lucro' }),
              data: netProfitSeries,
            },
          ],
        },
      ],
    }),
    [dailyCategories, expenseSeries, netProfitSeries, revenueSeries, t, theme.vars.palette]
  );

  const channelDonutSeries = useMemo(() => {
    const entries = channels4Way.ordered
      .filter((b) => b.revenue > 0)
      .map((b) => ({ label: channelLabel(b.channel), value: b.revenue }));
    return entries.length ? entries : [{ label: 'Sem vendas no período', value: 1 }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels4Way.ordered, t]);

  const openSession = useMemo(
    () => cashSessions.find((s) => s.status === 'open') || null,
    [cashSessions]
  );

  const pendingOnlineCount = useMemo(
    () => onlineOrders.filter((o) => o.status === 'pending').length,
    [onlineOrders]
  );

  const totalCustomerDebt = useMemo(
    () =>
      customers
        .filter((c) => c.active && c.currentDebt > 0)
        .reduce((acc, c) => acc + c.currentDebt, 0),
    [customers]
  );

  return (
    <DashboardContent maxWidth="xl">
      <PeriodFilterBar
        preset={preset}
        onPresetChange={setPreset}
        rangePicker={rangePicker}
        presets={DASHBOARD_PERIOD_PRESETS}
        maxRangeDays={31}
        onRefresh={refresh}
        refreshing={refreshing}
        lastUpdatedAt={lastUpdatedAt}
        title={t('periodFilter.overviewTitle', {
          defaultValue: 'Filtro de período — Visão Geral Executiva',
        })}
      />

      {loading ? (
        <ErpDashboardSkeleton />
      ) : (
        <Grid container spacing={3}>
          {/* Banner Executivo + Raio-X Rápido do Dia e Prévia do Mês */}
          <Grid xs={12} md={8}>
            <AppWelcome
              title={`Olá, ${user?.displayName || user?.email || 'Gestor'} 👋`}
              description={
                enterpriseId
                  ? `${openSession ? `Caixa Aberto (${openSession.code})` : 'Caixa fechado no momento'} • ${
                      pendingOnlineCount > 0
                        ? `${pendingOnlineCount} pedido(s) online aguardando aceite`
                        : 'Sem pedidos online pendentes'
                    }`
                  : 'Painel Administrativo SaaS Multi-Empresa'
              }
              img={<SeoIllustration hideBackground />}
              action={
                <Stack direction="row" spacing={1.25} flexWrap="wrap" useFlexGap>
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.pos.checkout}
                    variant="contained"
                    color="primary"
                    startIcon={<Iconify icon="solar:cart-large-2-bold" />}
                  >
                    Abrir PDV
                  </Button>
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.processing.create}
                    variant="soft"
                    color="info"
                    startIcon={<Iconify icon="solar:refresh-circle-bold" />}
                  >
                    Novo Beneficiamento
                  </Button>
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.general.salesFinance}
                    variant="outlined"
                    color="inherit"
                    startIcon={<Iconify icon="solar:chart-2-bold" />}
                  >
                    Vendas & Financeiro
                  </Button>
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.general.production}
                    variant="outlined"
                    color="inherit"
                    startIcon={<Iconify icon="solar:box-bold" />}
                  >
                    Produção
                  </Button>
                </Stack>
              }
            />
          </Grid>

          <Grid xs={12} md={4}>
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
              <Box>
                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
                  <Typography
                    variant="subtitle2"
                    sx={{
                      color: 'primary.darker',
                      [stylesMode.dark]: { color: 'primary.lighter' },
                    }}
                  >
                    Resumo de Hoje & Prévia do Mês
                  </Typography>
                  <Label
                    color={forecast.projectedGrowthPercent >= 0 ? 'success' : 'error'}
                    variant="soft"
                  >
                    {forecast.projectedGrowthPercent >= 0 ? '+' : ''}
                    {fPercent(forecast.projectedGrowthPercent)}
                  </Label>
                </Stack>

                <Typography variant="h3">{fCurrency(forecast.todayRevenue)}</Typography>
                <Typography variant="caption" color="text.secondary">
                  Hoje ({forecast.todaySalesCount} vendas) • Lucro est.:{' '}
                  {fCurrency(forecast.todayNetProfit)}
                </Typography>
              </Box>

              <Divider sx={{ borderStyle: 'dashed', my: 2 }} />

              <Stack spacing={1}>
                <Stack direction="row" justifyContent="space-between">
                  <Typography variant="body2" color="text.secondary">
                    Acumulado no mês ({forecast.daysElapsedInMonth}/{forecast.daysInMonth}d)
                  </Typography>
                  <Typography variant="subtitle2">{fCurrency(forecast.monthRevenue)}</Typography>
                </Stack>
                <Stack direction="row" justifyContent="space-between">
                  <Typography variant="body2" color="text.secondary">
                    Prévia de fechamento
                  </Typography>
                  <Typography
                    variant="subtitle2"
                    sx={{
                      color: 'success.dark',
                      [stylesMode.dark]: { color: 'success.light' },
                    }}
                  >
                    {fCurrency(forecast.projectedMonthRevenue)}
                  </Typography>
                </Stack>
              </Stack>
            </Card>
          </Grid>

          {/* Semáforo de Saúde do Sistema + O que fazer agora */}
          <Grid xs={12}>
            <SystemHealthCard report={healthReport} />
          </Grid>

          {/* 5 KPIs Principais com Escopo Explícito e Variação vs Período Anterior */}
          <Grid xs={12}>
            <Box
              display="grid"
              gap={3}
              gridTemplateColumns={{
                xs: '1fr',
                sm: 'repeat(2, 1fr)',
                md: 'repeat(3, 1fr)',
                xl: 'repeat(5, 1fr)',
              }}
            >
              <ErpKpiCard
                title="Faturamento Total"
                scope="all_channels"
                value={fCurrency(channels4Way.totalRevenue)}
                percent={
                  prevChannels4Way
                    ? calcGrowthPercent(channels4Way.totalRevenue, prevChannels4Way.totalRevenue)
                    : null
                }
                subtitle={`PDV ${fPercent(channels4Way.byChannel.pos.revenueSharePercent)} • Digital ${fPercent(channels4Way.byChannel.online_catalog.revenueSharePercent)}`}
                chart={{
                  colors: [theme.palette.primary.light, theme.palette.primary.main],
                  categories: dailyCategories,
                  series: revenueSeries,
                }}
              />

              <ErpKpiCard
                title="Pedidos"
                scope="all_channels"
                value={fNumber(channels4Way.totalOrders)}
                percent={
                  prevChannels4Way
                    ? calcGrowthPercent(channels4Way.totalOrders, prevChannels4Way.totalOrders)
                    : null
                }
                subtitle={`PDV ${channels4Way.byChannel.pos.ordersCount} • Mesa ${channels4Way.byChannel.table.ordersCount} • Digital ${channels4Way.byChannel.online_catalog.ordersCount}`}
                chartType="bar"
                chart={{
                  colors: [theme.palette.info.light, theme.palette.info.main],
                  categories: ordersDailyCats,
                  series: ordersDailySeries,
                }}
              />

              <ErpKpiCard
                title="Ticket Médio"
                scope="all_channels"
                value={fCurrency(channels4Way.avgTicket)}
                percent={
                  prevChannels4Way
                    ? calcGrowthPercent(channels4Way.avgTicket, prevChannels4Way.avgTicket)
                    : null
                }
                subtitle={`Margem bruta: ${channels4Way.totalMarginPercent !== null ? fPercent(channels4Way.totalMarginPercent) : '—'}`}
                chart={{
                  colors: [theme.palette.success.light, theme.palette.success.main],
                  categories: dailyCategories,
                  series: netProfitSeries,
                }}
              />

              <ErpKpiCard
                title="Itens Vendidos"
                scope="all_channels"
                value={fNumber(channels4Way.totalItems)}
                percent={
                  prevChannels4Way
                    ? calcGrowthPercent(channels4Way.totalItems, prevChannels4Way.totalItems)
                    : null
                }
                subtitle={`${productPerformance.byGroup.champion.count} campeões no mix`}
                chartType="bar"
                chart={{
                  colors: [theme.palette.warning.light, theme.palette.warning.main],
                  categories: ordersDailyCats,
                  series: ordersDailySeries,
                }}
              />

              <ErpKpiCard
                title="Aceite Online"
                scope="digital_only"
                value={fPercent(onlineFunnel.conversionRate)}
                percent={
                  prevOnlineFunnel
                    ? calcGrowthPercent(
                        onlineFunnel.conversionRate,
                        prevOnlineFunnel.conversionRate
                      )
                    : null
                }
                subtitle={`${onlineFunnel.total} pedido(s) digitais • ${onlineFunnel.delivered} entregues`}
                chart={{
                  colors: [theme.palette.secondary.light, theme.palette.secondary.main],
                  categories: ordersDailyCats,
                  series: ordersDailySeries,
                }}
              />
            </Box>
          </Grid>

          {/* Gráfico Principal Financeiro + Canais de Venda (4 Canais) */}
          <Grid xs={12} lg={8}>
            <BankingBalanceStatistics
              title="Fluxo Financeiro (Receita × Despesas × Lucro)"
              subheader="Competência financeira — evolução diária no período selecionado"
              chart={balanceStatisticsChart}
              sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
            />
          </Grid>

          <Grid xs={12} lg={4}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <AppCurrentDownload
                title="Canais de Venda (4 Canais)"
                subheader="Todas as plataformas — participação no faturamento"
                chart={{ series: channelDonutSeries }}
                sx={{ boxShadow: 'none', bgcolor: 'transparent' }}
              />
              <Divider sx={{ borderStyle: 'dashed' }} />
              <Stack spacing={1} sx={{ p: 2.5 }}>
                {channels4Way.ordered.map((bucket) => (
                  <Stack
                    key={bucket.channel}
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                      <Label variant="soft" color={CHANNEL_BADGE_COLOR[bucket.channel]}>
                        {channelLabel(bucket.channel)}
                      </Label>
                      <Typography variant="caption" color="text.secondary" noWrap>
                        {bucket.ordersCount} ped.
                      </Typography>
                    </Stack>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="subtitle2">{fCurrency(bucket.revenue)}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        ({fPercent(bucket.revenueSharePercent)})
                      </Typography>
                    </Stack>
                  </Stack>
                ))}
              </Stack>
            </Card>
          </Grid>

          {/* Top 5 Produtos (com Grupo ABC) + Top 5 Clientes Identificados */}
          <Grid xs={12} lg={6}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column' }}>
              <CardHeader
                title={
                  <Stack direction="row" spacing={1} alignItems="center">
                    <span>Top 5 Produtos Mais Vendidos</span>
                    <ScopeChip scope="all_channels" />
                  </Stack>
                }
                subheader="Por faturamento, classificação de mix e margem no período"
                action={
                  <Button
                    component={RouterLink}
                    href={`${paths.dashboard.general.salesFinance}#products-sales`}
                    size="small"
                    endIcon={<Iconify icon="eva:arrow-ios-forward-fill" width={16} />}
                  >
                    Ver tabela completa
                  </Button>
                }
                sx={{ mb: 1.5 }}
              />
              {topProducts.length === 0 ? (
                <ActionableEmptyState
                  title="Sem vendas de produtos no período"
                  description="Registre vendas no PDV, Mesa ou Cardápio Digital para acompanhar os campeões do mix."
                  actionLabel="Abrir PDV"
                  actionHref={paths.dashboard.pos.checkout}
                />
              ) : (
                <Scrollbar>
                  <Table sx={{ minWidth: 480 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>Produto</TableCell>
                        <TableCell>Grupo</TableCell>
                        <TableCell align="right">Qtd.</TableCell>
                        <TableCell align="right">Receita</TableCell>
                        <TableCell align="right">Margem</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {topProducts.map((item) => (
                        <TableRow key={item.productId || item.productName}>
                          <TableCell>
                            <ListItemText
                              primary={item.productName}
                              secondary={item.productSku || '—'}
                              primaryTypographyProps={{ variant: 'subtitle2' }}
                              secondaryTypographyProps={{ variant: 'caption' }}
                            />
                          </TableCell>
                          <TableCell>
                            <Label variant="soft" color={GROUP_COLOR[item.group]}>
                              {groupLabel(item.group)}
                            </Label>
                          </TableCell>
                          <TableCell align="right">
                            {fNumber(item.qtySold)} {item.unit}
                          </TableCell>
                          <TableCell align="right">{fCurrency(item.revenue)}</TableCell>
                          <TableCell align="right">
                            <Label
                              variant="soft"
                              color={item.marginPercent >= 30 ? 'success' : 'warning'}
                            >
                              {fPercent(item.marginPercent)}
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

          <Grid xs={12} lg={6}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column' }}>
              <CardHeader
                title={
                  <Stack direction="row" spacing={1} alignItems="center">
                    <span>Top 5 Clientes Identificados</span>
                    <ScopeChip scope="all_channels" />
                  </Stack>
                }
                subheader="Maiores compradores no período (exclui balcão anônimo)"
                action={
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.general.salesFinance}
                    size="small"
                    endIcon={<Iconify icon="eva:arrow-ios-forward-fill" width={16} />}
                  >
                    Ver ranking
                  </Button>
                }
                sx={{ mb: 1.5 }}
              />
              {topCustomers.length === 0 ? (
                <ActionableEmptyState
                  title="Nenhum cliente identificado no período"
                  description="Vincule clientes no PDV ou receba pedidos pelo Cardápio Digital para acompanhar recorrência."
                  actionLabel="Ver clientes"
                  actionHref={paths.dashboard.customers.list}
                />
              ) : (
                <Scrollbar>
                  <Table sx={{ minWidth: 420 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>Cliente</TableCell>
                        <TableCell align="right">Compras</TableCell>
                        <TableCell align="right">Total Gasto</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {topCustomers.map((c) => (
                        <TableRow key={c.key}>
                          <TableCell>
                            <Stack direction="row" spacing={1.5} alignItems="center">
                              <Avatar
                                sx={{
                                  width: 32,
                                  height: 32,
                                  bgcolor: varAlpha(theme.vars.palette.primary.mainChannel, 0.16),
                                  color: 'primary.dark',
                                  [stylesMode.dark]: { color: 'primary.light' },
                                }}
                              >
                                {c.customerName.charAt(0).toUpperCase()}
                              </Avatar>
                              <ListItemText
                                primary={c.customerName}
                                secondary={`Ticket médio ${fCurrency(c.avgTicket)}`}
                                primaryTypographyProps={{ variant: 'subtitle2' }}
                                secondaryTypographyProps={{ variant: 'caption' }}
                              />
                            </Stack>
                          </TableCell>
                          <TableCell align="right">{c.ordersCount}</TableCell>
                          <TableCell align="right">
                            <Typography variant="subtitle2">{fCurrency(c.totalSpent)}</Typography>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Scrollbar>
              )}
            </Card>
          </Grid>

          {/* Vendas Recentes (com badges dos 4 canais) + Alertas Operacionais */}
          <Grid xs={12} lg={8}>
            <Card sx={{ height: 1, display: 'flex', flexDirection: 'column' }}>
              <CardHeader
                title={
                  <Stack direction="row" spacing={1} alignItems="center">
                    <span>Vendas Recentes</span>
                    <ScopeChip scope="all_channels" />
                  </Stack>
                }
                subheader="Últimas movimentações em PDV, Mesas, Cardápio Digital e Gestor"
                action={
                  <Button
                    component={RouterLink}
                    href={paths.dashboard.pos.sales}
                    size="small"
                    endIcon={<Iconify icon="eva:arrow-ios-forward-fill" width={16} />}
                  >
                    Ver todas
                  </Button>
                }
                sx={{ mb: 1.5 }}
              />
              {filteredSales.length === 0 ? (
                <ActionableEmptyState
                  title="Nenhuma venda registrada neste período"
                  description="Abra o caixa e lance uma venda no PDV ou receba pedidos online para acompanhar aqui."
                  actionLabel="Abrir PDV"
                  actionHref={paths.dashboard.pos.checkout}
                />
              ) : (
                <Scrollbar>
                  <Table sx={{ minWidth: 640 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>Código</TableCell>
                        <TableCell>Canal</TableCell>
                        <TableCell>Cliente</TableCell>
                        <TableCell>Data</TableCell>
                        <TableCell align="right">Total</TableCell>
                        <TableCell align="right">Status</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {filteredSales.slice(0, 6).map((sale) => {
                        const derived = resolveDerivedSaleChannel(sale, onlineOrderById);
                        return (
                          <TableRow
                            key={sale.id}
                            hover
                            component={RouterLink}
                            href={paths.dashboard.pos.saleDetails(sale.id)}
                            sx={{ textDecoration: 'none', color: 'inherit' }}
                          >
                            <TableCell sx={{ fontWeight: 600 }}>{sale.code}</TableCell>
                            <TableCell>
                              <Label variant="soft" color={CHANNEL_BADGE_COLOR[derived]}>
                                {channelLabel(derived)}
                              </Label>
                            </TableCell>
                            <TableCell>{sale.customerName || 'Consumidor Final'}</TableCell>
                            <TableCell>
                              {sale.createdAt ? fDateTime(sale.createdAt) : '—'}
                            </TableCell>
                            <TableCell align="right">{fCurrency(sale.total)}</TableCell>
                            <TableCell align="right">
                              <Label
                                variant="soft"
                                color={sale.status === 'completed' ? 'success' : 'error'}
                              >
                                {sale.status === 'completed' ? 'Concluída' : 'Cancelada'}
                              </Label>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </Scrollbar>
              )}
            </Card>
          </Grid>

          <Grid xs={12} lg={4}>
            <Card sx={{ height: 1 }}>
              <CardHeader
                title="Resumo Operacional"
                subheader="Estoque, validade, fila online e fiado"
              />
              <Stack spacing={2} sx={{ p: 3 }}>
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'background.neutral' }}
                >
                  <ListItemText
                    primary="Produtos com estoque baixo"
                    secondary="Abaixo do mínimo cadastrado"
                    primaryTypographyProps={{ variant: 'subtitle2' }}
                    secondaryTypographyProps={{ variant: 'caption' }}
                  />
                  <Label color={alerts.lowStock.length > 0 ? 'error' : 'success'} variant="soft">
                    {alerts.lowStock.length}
                  </Label>
                </Stack>

                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'background.neutral' }}
                >
                  <ListItemText
                    primary="Lotes vencendo (≤ 7 dias)"
                    secondary="Atenção ao giro FIFO"
                    primaryTypographyProps={{ variant: 'subtitle2' }}
                    secondaryTypographyProps={{ variant: 'caption' }}
                  />
                  <Label
                    color={alerts.expiringBatches.length > 0 ? 'warning' : 'success'}
                    variant="soft"
                  >
                    {alerts.expiringBatches.length}
                  </Label>
                </Stack>

                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'background.neutral' }}
                >
                  <ListItemText
                    primary="Pedidos online pendentes"
                    secondary="Aguardando aceite na fila"
                    primaryTypographyProps={{ variant: 'subtitle2' }}
                    secondaryTypographyProps={{ variant: 'caption' }}
                  />
                  <Label color={pendingOnlineCount > 0 ? 'info' : 'default'} variant="soft">
                    {pendingOnlineCount}
                  </Label>
                </Stack>

                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'background.neutral' }}
                >
                  <ListItemText
                    primary="Contas a receber (Fiado)"
                    secondary="Débito acumulado de clientes"
                    primaryTypographyProps={{ variant: 'subtitle2' }}
                    secondaryTypographyProps={{ variant: 'caption' }}
                  />
                  <Typography
                    variant="subtitle2"
                    sx={{
                      color: 'warning.dark',
                      [stylesMode.dark]: { color: 'warning.light' },
                    }}
                  >
                    {fCurrency(totalCustomerDebt)}
                  </Typography>
                </Stack>

                <Button
                  component={RouterLink}
                  href={paths.dashboard.general.production}
                  variant="soft"
                  color="primary"
                  fullWidth
                  endIcon={<Iconify icon="eva:arrow-ios-forward-fill" width={16} />}
                >
                  Ver painel de Produção & Estoque
                </Button>
              </Stack>
            </Card>
          </Grid>
        </Grid>
      )}
    </DashboardContent>
  );
}
