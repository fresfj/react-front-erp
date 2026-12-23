import type { Sale } from 'src/api/firestore/sales';
import type { PeriodBounds } from 'src/components/period-filter';

import { useMemo, useState } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import CardHeader from '@mui/material/CardHeader';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import { paths } from 'src/routes/paths';

import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Chart, useChart, ChartSelect, ChartLegends } from 'src/components/chart';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';
import {
  type TimeGranularity,
  computePeriodComparisonSeries,
} from '../period-comparison';

// ----------------------------------------------------------------------

type Props = {
  sales: Sale[];
  currentBounds: PeriodBounds;
  previousBounds: PeriodBounds | null;
};

export function PeriodComparisonChart({ sales, currentBounds, previousBounds }: Props) {
  const theme = useTheme();
  const { t } = useTranslate('common');

  const [granularity, setGranularity] = useState<TimeGranularity>('day');
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue');

  const revenueLabel = t('dashboardAnalytics.comparison.revenue', { defaultValue: 'Receita (R$)' });
  const ordersLabel = t('dashboardAnalytics.comparison.orders', { defaultValue: 'Pedidos (Qtd)' });

  const comparison = useMemo(
    () =>
      computePeriodComparisonSeries({
        sales,
        currentBounds,
        previousBounds,
        granularity,
      }),
    [currentBounds, granularity, previousBounds, sales]
  );

  const isRevenue = metric === 'revenue';
  const currentSeries = isRevenue ? comparison.currentRevenue : comparison.currentOrders;
  const previousSeries = isRevenue ? comparison.previousRevenue : comparison.previousOrders;
  const currentTotal = isRevenue ? comparison.currentTotalRevenue : comparison.currentTotalOrders;
  const previousTotal = isRevenue
    ? comparison.previousTotalRevenue
    : comparison.previousTotalOrders;
  const deltaPercent = isRevenue ? comparison.revenueDeltaPercent : comparison.ordersDeltaPercent;

  const hasAnyData = currentTotal > 0 || previousTotal > 0;

  const chartOptions = useChart({
    colors: [theme.palette.primary.main, theme.palette.grey[500]],
    stroke: {
      width: [3, 2],
      dashArray: [0, 5],
      curve: 'smooth',
    },
    xaxis: {
      categories: comparison.labels.length ? comparison.labels : ['—'],
    },
    tooltip: {
      shared: true,
      intersect: false,
      y: {
        formatter: (value: number) =>
          isRevenue ? fCurrency(value) : `${fNumber(value)} pedido(s)`,
      },
    },
  });

  return (
    <Card sx={{ height: 1, display: 'flex', flexDirection: 'column' }}>
      <CardHeader
        title={
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <span>
              {t('dashboardAnalytics.comparison.title', {
                defaultValue: 'Evolução de Vendas (Atual × Período Anterior)',
              })}
            </span>
            <ScopeChip scope="all_channels" />
          </Stack>
        }
        subheader={t('dashboardAnalytics.comparison.subtitle', {
          defaultValue:
            'Compare a curva do período selecionado contra o período anterior equivalente (linha tracejada)',
        })}
        action={
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={granularity}
              onChange={(_, next: TimeGranularity | null) => {
                if (next) setGranularity(next);
              }}
            >
              <ToggleButton value="day">
                {t('dashboardAnalytics.comparison.day', { defaultValue: 'Dia' })}
              </ToggleButton>
              <ToggleButton value="week">
                {t('dashboardAnalytics.comparison.week', { defaultValue: 'Semana' })}
              </ToggleButton>
              <ToggleButton value="month">
                {t('dashboardAnalytics.comparison.month', { defaultValue: 'Mês' })}
              </ToggleButton>
            </ToggleButtonGroup>

            <ChartSelect
              options={[revenueLabel, ordersLabel]}
              value={isRevenue ? revenueLabel : ordersLabel}
              onChange={(val) => setMetric(val === ordersLabel ? 'orders' : 'revenue')}
            />
          </Stack>
        }
        sx={{ mb: 1.5 }}
      />

      {!hasAnyData ? (
        <ActionableEmptyState
          title={t('dashboardAnalytics.comparison.emptyTitle', {
            defaultValue: 'Sem vendas nos períodos comparados',
          })}
          description={t('dashboardAnalytics.comparison.emptyDescription', {
            defaultValue:
              'Registre vendas no PDV, Mesa ou Cardápio Online para visualizar a curva comparativa.',
          })}
          actionLabel={t('dashboardAnalytics.comparison.emptyCta', { defaultValue: 'Abrir PDV' })}
          actionHref={paths.dashboard.pos.checkout}
        />
      ) : (
        <>
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            flexWrap="wrap"
            gap={1.5}
            sx={{ px: 3 }}
          >
            <ChartLegends
              colors={chartOptions?.colors}
              labels={[
                t('dashboardAnalytics.comparison.currentPeriod', {
                  defaultValue: 'Período atual',
                }),
                t('dashboardAnalytics.comparison.previousPeriod', {
                  defaultValue: 'Período anterior',
                }),
              ]}
              values={[
                isRevenue ? fCurrency(currentTotal) : `${fNumber(currentTotal)} pedidos`,
                isRevenue ? fCurrency(previousTotal) : `${fNumber(previousTotal)} pedidos`,
              ]}
              sx={{ gap: 3 }}
            />

            {previousBounds && (
              <Label variant="soft" color={deltaPercent >= 0 ? 'success' : 'error'}>
                {deltaPercent > 0 ? '+' : ''}
                {fPercent(deltaPercent)} vs período anterior
              </Label>
            )}
          </Stack>

          <Box sx={{ flexGrow: 1, display: 'flex', alignItems: 'center' }}>
            <Chart
              type="line"
              series={[
                {
                  name: t('dashboardAnalytics.comparison.currentPeriod', {
                    defaultValue: 'Período atual',
                  }),
                  data: currentSeries,
                },
                {
                  name: t('dashboardAnalytics.comparison.previousPeriod', {
                    defaultValue: 'Período anterior',
                  }),
                  data: previousSeries,
                },
              ]}
              options={chartOptions}
              height={320}
              sx={{ width: 1, py: 2, pl: 1, pr: 2.5 }}
            />
          </Box>
        </>
      )}
    </Card>
  );
}
