
import Card from '@mui/material/Card';
import { useTheme } from '@mui/material/styles';
import CardHeader from '@mui/material/CardHeader';

import { fNumber } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Chart, useChart, ChartLegends } from 'src/components/chart';

import { ScopeChip } from './scope-chip';

import type { MenuDailyTrendPoint } from '../menu-analytics';

// ----------------------------------------------------------------------

type Props = {
  series: MenuDailyTrendPoint[];
};

export function MenuTrafficTrendChart({ series }: Props) {
  const theme = useTheme();
  const { t } = useTranslate('common');

  const labels = {
    menuViews: t('menuAnalytics.trend.menuViews', { defaultValue: 'Visitas ao cardápio' }),
    productViews: t('menuAnalytics.trend.productViews', { defaultValue: 'Visualizações de itens' }),
    orders: t('menuAnalytics.trend.orders', { defaultValue: 'Pedidos concluídos' }),
  };

  const colors = [
    theme.palette.primary.main,
    theme.palette.info.main,
    theme.palette.success.main,
  ];

  const categories = series.map((p) => p.label);
  const totalMenuViews = series.reduce((sum, p) => sum + p.menuViews, 0);
  const totalProductViews = series.reduce((sum, p) => sum + p.productViews, 0);
  const totalOrders = series.reduce((sum, p) => sum + p.orders, 0);

  const chartSeries = [
    { name: labels.menuViews, data: series.map((p) => p.menuViews) },
    { name: labels.productViews, data: series.map((p) => p.productViews) },
    { name: labels.orders, data: series.map((p) => p.orders) },
  ];

  const chartOptions = useChart({
    colors,
    stroke: { width: [2.5, 2, 2.5], curve: 'smooth' },
    fill: {
      type: ['gradient', 'solid', 'solid'],
      opacity: [0.18, 1, 1],
    },
    xaxis: {
      categories,
      tickAmount: Math.min(10, Math.max(2, categories.length)),
    },
    yaxis: [
      {
        title: { text: '' },
        labels: { formatter: (val: number) => fNumber(Math.round(val)) },
      },
    ],
    tooltip: {
      shared: true,
      intersect: false,
      y: {
        formatter: (val: number) => fNumber(Math.round(val)),
      },
    },
    legend: { show: false },
  });

  return (
    <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardHeader
        title={t('menuAnalytics.trend.title', { defaultValue: 'Evolução diária: Visitas × Pedidos' })}
        subheader={t('menuAnalytics.trend.subheader', {
          defaultValue: 'Acompanhamento dia a dia do tráfego e fechamento no Cardápio Digital',
        })}
        action={<ScopeChip scope="digital_only" />}
      />

      <ChartLegends
        colors={colors}
        labels={[labels.menuViews, labels.productViews, labels.orders]}
        values={[fNumber(totalMenuViews), fNumber(totalProductViews), fNumber(totalOrders)]}
        sx={{ px: 3, pt: 2, gap: 3 }}
      />

      <Chart
        type="area"
        series={chartSeries}
        options={chartOptions}
        height={320}
        sx={{ py: 2, pl: 1, pr: 2.5, flexGrow: 1 }}
      />
    </Card>
  );
}
