
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { useTheme } from '@mui/material/styles';
import Grid from '@mui/material/Unstable_Grid2';
import AlertTitle from '@mui/material/AlertTitle';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';
import { DashboardContent } from 'src/layouts/dashboard';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { useDateRangePicker } from 'src/components/custom-date-range-picker';
import {
  PeriodFilterBar,
  resolvePeriodBounds,
  type DateFilterPreset,
  DASHBOARD_PERIOD_PRESETS,
} from 'src/components/period-filter';

import { useAuthContext } from 'src/auth/hooks';

import { ErpKpiCard } from '../components/erp-kpi-card';
import { MenuFunnelCard } from '../components/menu-funnel-card';
import { useMenuAnalyticsData } from '../use-menu-analytics-data';
import { computeComplementAnalytics } from '../complement-analytics';
import { MenuTopBottomCard } from '../components/menu-top-bottom-card';
import { MenuComplementsCard } from '../components/menu-complements-card';
import { ErpDashboardSkeleton } from '../components/erp-dashboard-skeleton';
import { MenuTrafficTrendChart } from '../components/menu-traffic-trend-chart';
import { calcGrowthPercent, resolvePreviousPeriodBounds } from '../erp-analytics';
import { computeMenuFunnel, computeMenuProductConversion } from '../menu-analytics';
import {
  QUADRANT_COLOR,
  MenuProductConversionTableCard,
} from '../components/menu-product-conversion-table-card';

import type { MenuProductQuadrant } from '../menu-analytics';

// ----------------------------------------------------------------------

const QUADRANT_ICONS: Record<MenuProductQuadrant, string> = {
  champion: 'solar:cup-star-bold-duotone',
  high_views_low_conversion: 'solar:eye-closed-bold-duotone',
  promising: 'solar:graph-up-bold-duotone',
  low_result: 'solar:sleeping-square-bold-duotone',
};

export function OverviewMenuAnalyticsView() {
  const { user } = useAuthContext();
  const theme = useTheme();
  const { t } = useTranslate('common');

  const enterpriseId = user?.enterpriseId as string | undefined;

  const [preset, setPreset] = useState<DateFilterPreset>('30d');
  const rangePicker = useDateRangePicker(dayjs().subtract(29, 'day'), dayjs());
  const [quadrantFilter, setQuadrantFilter] = useState<'all' | MenuProductQuadrant>('all');

  const { data, loading, refreshing, lastUpdatedAt, refresh } = useMenuAnalyticsData(enterpriseId);
  const { products, complementGroups, onlineOrders, dailyDocs, onlineStoreSlug } = data;

  const bounds = useMemo(
    () => resolvePeriodBounds(preset, rangePicker.startDate, rangePicker.endDate),
    [preset, rangePicker.startDate, rangePicker.endDate]
  );

  const prevBounds = useMemo(
    () => resolvePreviousPeriodBounds(preset, bounds),
    [preset, bounds]
  );

  const funnel = useMemo(
    () => computeMenuFunnel(dailyDocs, onlineOrders, bounds),
    [dailyDocs, onlineOrders, bounds]
  );

  const prevFunnel = useMemo(
    () => (prevBounds ? computeMenuFunnel(dailyDocs, onlineOrders, prevBounds) : null),
    [dailyDocs, onlineOrders, prevBounds]
  );

  const productConversion = useMemo(
    () =>
      computeMenuProductConversion({
        products,
        dailyDocs,
        onlineOrders,
        bounds,
      }),
    [products, dailyDocs, onlineOrders, bounds]
  );

  const complements = useMemo(
    () =>
      computeComplementAnalytics({
        onlineOrders,
        complementGroups,
        bounds,
      }),
    [onlineOrders, complementGroups, bounds]
  );

  const prevComplements = useMemo(
    () =>
      prevBounds
        ? computeComplementAnalytics({
            onlineOrders,
            complementGroups,
            bounds: prevBounds,
          })
        : null,
    [onlineOrders, complementGroups, prevBounds]
  );

  const sparkCategories = useMemo(
    () => funnel.dailySeries.map((d) => d.label),
    [funnel.dailySeries]
  );

  const handleSelectQuadrantCard = (q: MenuProductQuadrant) => {
    setQuadrantFilter((prev) => (prev === q ? 'all' : q));
    const el = document.getElementById('menu-product-conversion');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (loading) {
    return (
      <DashboardContent maxWidth="xl">
        <ErpDashboardSkeleton />
      </DashboardContent>
    );
  }

  const quadrantCards: Array<{ key: MenuProductQuadrant; title: string; hint: string }> = [
    {
      key: 'champion',
      title: t('menuAnalytics.quadrants.champion', { defaultValue: 'Campeões' }),
      hint: t('menuAnalytics.quadrants.championHint', {
        defaultValue: 'Boa procura e alta conversão',
      }),
    },
    {
      key: 'high_views_low_conversion',
      title: t('menuAnalytics.quadrants.high_views_low_conversion', {
        defaultValue: 'Alta visita / Baixa conversão',
      }),
      hint: t('menuAnalytics.quadrants.high_views_low_conversionHint', {
        defaultValue: 'Atraem cliques, mas não fecham — revise foto/preço',
      }),
    },
    {
      key: 'promising',
      title: t('menuAnalytics.quadrants.promising', { defaultValue: 'Promissores' }),
      hint: t('menuAnalytics.quadrants.promisingHint', {
        defaultValue: 'Convertem bem — dê mais destaque',
      }),
    },
    {
      key: 'low_result',
      title: t('menuAnalytics.quadrants.low_result', { defaultValue: 'Pouco resultado' }),
      hint: t('menuAnalytics.quadrants.low_resultHint', {
        defaultValue: 'Pouca saída ou invisíveis no cardápio',
      }),
    },
  ];

  const menuViewsGrowth = prevFunnel
    ? calcGrowthPercent(funnel.menuViews, prevFunnel.menuViews)
    : null;
  const productViewsGrowth = prevFunnel
    ? calcGrowthPercent(funnel.productViews, prevFunnel.productViews)
    : null;
  const conversionGrowth =
    prevFunnel && funnel.overallConversionRate !== null && prevFunnel.overallConversionRate !== null
      ? calcGrowthPercent(funnel.overallConversionRate, prevFunnel.overallConversionRate)
      : null;
  const revenueGrowth = prevFunnel
    ? calcGrowthPercent(funnel.onlineRevenue, prevFunnel.onlineRevenue)
    : null;
  const complementsGrowth = prevComplements
    ? calcGrowthPercent(complements.complementsRevenue, prevComplements.complementsRevenue)
    : null;

  return (
    <DashboardContent maxWidth="xl">
      <CustomBreadcrumbs
        heading={t('menuAnalytics.title', { defaultValue: 'Cardápio: Visualização × Conversão' })}
        links={[
          { name: t('nav.dashboard', { defaultValue: 'Dashboard' }), href: paths.dashboard.root },
          { name: t('menuAnalytics.breadcrumb', { defaultValue: 'Cardápio Digital' }) },
        ]}
        action={
          onlineStoreSlug ? (
            <Button
              component="a"
              href={paths.publicStore.root(onlineStoreSlug)}
              target="_blank"
              rel="noopener noreferrer"
              variant="outlined"
              color="primary"
              startIcon={<Iconify icon="solar:shop-bold-duotone" width={18} />}
            >
              {t('menuAnalytics.openStore', { defaultValue: 'Abrir cardápio' })}
            </Button>
          ) : (
            <Button
              component={RouterLink}
              href={paths.dashboard.account.onlineStore}
              variant="contained"
              startIcon={<Iconify icon="solar:settings-bold-duotone" width={18} />}
            >
              {t('menuAnalytics.configureStore', { defaultValue: 'Configurar loja online' })}
            </Button>
          )
        }
        sx={{ mb: 2 }}
      />

      <Box sx={{ mb: 3 }}>
        <PeriodFilterBar
          preset={preset}
          onPresetChange={setPreset}
          rangePicker={rangePicker}
          presets={DASHBOARD_PERIOD_PRESETS}
          maxRangeDays={31}
          onRefresh={refresh}
          refreshing={refreshing}
          lastUpdatedAt={lastUpdatedAt}
        />
      </Box>

      {!funnel.hasTelemetry && funnel.ordersCompleted > 0 && (
        <Alert severity="info" variant="outlined" sx={{ mb: 3, borderRadius: 1.5 }}>
          <AlertTitle>
            {t('menuAnalytics.telemetryNoticeTitle', {
              defaultValue: 'Telemetria de visualizações recém-ativada',
            })}
          </AlertTitle>
          {t('menuAnalytics.telemetryNoticeBody', {
            defaultValue:
              'Ainda não há registros de visitas no período selecionado. Assim que clientes acessarem seu Cardápio Digital, o funil e as taxas de conversão serão preenchidos automaticamente. Pedidos online, ranking de saída e adicionais abaixo já refletem o histórico real.',
          })}
        </Alert>
      )}

      {/* Faixa de 5 KPIs */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid xs={12} sm={6} lg={4} xl={2.4}>
          <ErpKpiCard
            title={t('menuAnalytics.kpi.menuViews', { defaultValue: 'Visitas ao cardápio' })}
            value={fNumber(funnel.menuViews)}
            subtitle={t('menuAnalytics.kpi.uniqueSessions', {
              count: funnel.uniqueSessions,
              defaultValue: `${fNumber(funnel.uniqueSessions)} sessões únicas`,
            })}
            scope="digital_only"
            percent={menuViewsGrowth}
            chart={{
              colors: [theme.palette.primary.light, theme.palette.primary.main],
              categories: sparkCategories,
              series: funnel.dailySeries.map((d) => d.menuViews),
            }}
          />
        </Grid>

        <Grid xs={12} sm={6} lg={4} xl={2.4}>
          <ErpKpiCard
            title={t('menuAnalytics.kpi.productViews', { defaultValue: 'Visualizações de itens' })}
            value={fNumber(funnel.productViews)}
            subtitle={
              funnel.avgProductViewsPerVisit !== null
                ? t('menuAnalytics.kpi.viewsPerVisit', {
                    avg: funnel.avgProductViewsPerVisit.toFixed(1),
                    defaultValue: `${funnel.avgProductViewsPerVisit.toFixed(1)} itens por visita`,
                  })
                : '—'
            }
            scope="digital_only"
            percent={productViewsGrowth}
            chart={{
              colors: [theme.palette.info.light, theme.palette.info.main],
              categories: sparkCategories,
              series: funnel.dailySeries.map((d) => d.productViews),
            }}
          />
        </Grid>

        <Grid xs={12} sm={6} lg={4} xl={2.4}>
          <ErpKpiCard
            title={t('menuAnalytics.kpi.conversion', { defaultValue: 'Conversão geral' })}
            value={funnel.overallConversionRate !== null ? fPercent(funnel.overallConversionRate) : '—'}
            subtitle={
              funnel.checkoutCompletionRate !== null
                ? t('menuAnalytics.kpi.checkoutCompletion', {
                    rate: fPercent(funnel.checkoutCompletionRate),
                    defaultValue: `Fechamento do checkout: ${fPercent(funnel.checkoutCompletionRate)}`,
                  })
                : '—'
            }
            scope="digital_only"
            percent={conversionGrowth}
            chart={{
              colors: [theme.palette.secondary.light, theme.palette.secondary.main],
              categories: sparkCategories,
              series: funnel.dailySeries.map((d) =>
                d.menuViews > 0 ? Math.round((d.orders / d.menuViews) * 1000) / 10 : 0
              ),
            }}
          />
        </Grid>

        <Grid xs={12} sm={6} lg={6} xl={2.4}>
          <ErpKpiCard
            title={t('menuAnalytics.kpi.onlineRevenue', { defaultValue: 'Receita do cardápio' })}
            value={fCurrency(funnel.onlineRevenue)}
            subtitle={t('menuAnalytics.kpi.ordersCount', {
              count: funnel.ordersCompleted,
              defaultValue: `${fNumber(funnel.ordersCompleted)} pedidos concluídos`,
            })}
            scope="digital_only"
            percent={revenueGrowth}
            chartType="bar"
            chart={{
              colors: [theme.palette.success.light, theme.palette.success.main],
              categories: sparkCategories,
              series: funnel.dailySeries.map((d) => d.revenue),
            }}
          />
        </Grid>

        <Grid xs={12} sm={12} lg={6} xl={2.4}>
          <ErpKpiCard
            title={t('menuAnalytics.kpi.complementsRevenue', {
              defaultValue: 'Receita de adicionais',
            })}
            value={fCurrency(complements.complementsRevenue)}
            subtitle={
              complements.adoptionRatePercent !== null
                ? t('menuAnalytics.kpi.adoptionRate', {
                    rate: fPercent(complements.adoptionRatePercent),
                    defaultValue: `Presente em ${fPercent(complements.adoptionRatePercent)} dos pedidos`,
                  })
                : '—'
            }
            scope="digital_only"
            percent={complementsGrowth}
            chart={{
              colors: [theme.palette.warning.light, theme.palette.warning.main],
              categories: sparkCategories,
              series: funnel.dailySeries.map((d) => d.orders),
            }}
          />
        </Grid>
      </Grid>

      {/* Bloco 1: Funil + Evolução Diária */}
      <Grid container spacing={3} sx={{ mb: 3 }}>
        <Grid xs={12} md={5}>
          <MenuFunnelCard funnel={funnel} onlineStoreSlug={onlineStoreSlug} />
        </Grid>
        <Grid xs={12} md={7}>
          <MenuTrafficTrendChart series={funnel.dailySeries} />
        </Grid>
      </Grid>

      {/* Bloco 2: 4 Quadrantes Clicáveis + Mais/Menos Vendem */}
      <Grid container spacing={3} sx={{ mb: 3 }}>
        <Grid xs={12} md={5}>
          <Stack spacing={2} sx={{ height: '100%' }}>
            {quadrantCards.map((card) => {
              const color = QUADRANT_COLOR[card.key];
              const count = productConversion.countsByQuadrant[card.key];
              const selected = quadrantFilter === card.key;

              return (
                <Card
                  key={card.key}
                  sx={{
                    flex: 1,
                    border: (th) =>
                      selected
                        ? `1.5px solid ${th.vars.palette[color].main}`
                        : `1px solid ${varAlpha(th.vars.palette.grey['500Channel'], 0.16)}`,
                    bgcolor: (th) =>
                      selected ? varAlpha(th.vars.palette[color].mainChannel, 0.08) : undefined,
                  }}
                >
                  <ButtonBase
                    onClick={() => handleSelectQuadrantCard(card.key)}
                    sx={{
                      width: '100%',
                      height: '100%',
                      p: 2,
                      textAlign: 'left',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 1.5,
                    }}
                  >
                    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
                      <Box
                        sx={(th) => ({
                          width: 42,
                          height: 42,
                          borderRadius: 1.5,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          color: th.vars.palette[color].main,
                          bgcolor: varAlpha(th.vars.palette[color].mainChannel, 0.14),
                        })}
                      >
                        <Iconify icon={QUADRANT_ICONS[card.key]} width={22} />
                      </Box>

                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="subtitle2" noWrap>
                          {card.title}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {card.hint}
                        </Typography>
                      </Box>
                    </Stack>

                    <Label variant={selected ? 'filled' : 'soft'} color={color}>
                      {fNumber(count)}
                    </Label>
                  </ButtonBase>
                </Card>
              );
            })}
          </Stack>
        </Grid>

        <Grid xs={12} md={7}>
          <MenuTopBottomCard
            topSelling={productConversion.topSelling}
            leastSelling={productConversion.leastSelling}
          />
        </Grid>
      </Grid>

      {/* Bloco 3: Tabela Completa de Visualização × Conversão */}
      <Box sx={{ mb: 3 }}>
        <MenuProductConversionTableCard
          rows={productConversion.rows}
          countsByQuadrant={productConversion.countsByQuadrant}
          categories={productConversion.categories}
          quadrantFilter={quadrantFilter}
          onChangeQuadrantFilter={setQuadrantFilter}
        />
      </Box>

      {/* Bloco 4: Desempenho de Adicionais / Complementos */}
      <MenuComplementsCard summary={complements} />
    </DashboardContent>
  );
}
