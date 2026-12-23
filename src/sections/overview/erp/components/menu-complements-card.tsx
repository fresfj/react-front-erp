
import dayjs from 'dayjs';
import { useState } from 'react';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import TableRow from '@mui/material/TableRow';
import Grid from '@mui/material/Unstable_Grid2';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import LinearProgress from '@mui/material/LinearProgress';

import { paths } from 'src/routes/paths';

import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { TablePaginationCustom } from 'src/components/table';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';
import { exportRowsToCsv, exportRowsToXlsx, type ExportColumn } from '../export-report';

import type {
  ComplementGroupMetricRow,
  ComplementOptionMetricRow,
  ComplementAnalyticsSummary,
} from '../complement-analytics';

// ----------------------------------------------------------------------

type Props = {
  summary: ComplementAnalyticsSummary;
};

export function MenuComplementsCard({ summary }: Props) {
  const { t } = useTranslate('common');
  const [tab, setTab] = useState<'options' | 'groups'>('options');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const exportBaseName = `adicionais-cardapio-${dayjs().format('YYYY-MM-DD')}`;

  const optionColumns: ExportColumn<ComplementOptionMetricRow>[] = [
    { header: t('menuAnalytics.complements.colOption', { defaultValue: 'Adicional' }), value: (r) => r.optionName },
    { header: t('menuAnalytics.complements.colGroup', { defaultValue: 'Grupo' }), value: (r) => r.groupName },
    { header: t('menuAnalytics.complements.colSelections', { defaultValue: 'Escolhas' }), value: (r) => r.timesSelected },
    { header: t('menuAnalytics.complements.colQty', { defaultValue: 'Qtd vendida' }), value: (r) => r.totalQty },
    { header: t('menuAnalytics.complements.colAvgPrice', { defaultValue: 'Preço médio (R$)' }), value: (r) => r.avgUnitPrice },
    { header: t('menuAnalytics.complements.colRevenue', { defaultValue: 'Receita (R$)' }), value: (r) => r.revenue },
    { header: 'Participação (%)', value: (r) => r.sharePercent },
  ];

  const groupColumns: ExportColumn<ComplementGroupMetricRow>[] = [
    { header: t('menuAnalytics.complements.colGroup', { defaultValue: 'Grupo' }), value: (r) => r.groupName },
    { header: t('menuAnalytics.complements.colSelections', { defaultValue: 'Escolhas' }), value: (r) => r.timesSelected },
    { header: t('menuAnalytics.complements.colQty', { defaultValue: 'Qtd vendida' }), value: (r) => r.totalQty },
    { header: t('menuAnalytics.complements.colRevenue', { defaultValue: 'Receita (R$)' }), value: (r) => r.revenue },
    { header: 'Participação (%)', value: (r) => r.sharePercent },
  ];

  const hasData = summary.options.length > 0;
  const activeCount = tab === 'options' ? summary.options.length : summary.groups.length;
  const pagedOptions = summary.options.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);
  const pagedGroups = summary.groups.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);

  return (
    <Card>
      <CardHeader
        title={t('menuAnalytics.complements.title', {
          defaultValue: 'Desempenho de Adicionais e Complementos',
        })}
        subheader={t('menuAnalytics.complements.subheader', {
          defaultValue: 'Impacto dos opcionais no ticket médio e ranking dos mais escolhidos',
        })}
        action={
          <Stack direction="row" spacing={1} alignItems="center">
            <ScopeChip scope="digital_only" />
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              disabled={!hasData}
              startIcon={<Iconify icon="solar:file-text-bold-duotone" width={16} />}
              onClick={() => {
                if (tab === 'options') {
                  exportRowsToCsv(`${exportBaseName}-opcoes.csv`, optionColumns, summary.options);
                } else {
                  exportRowsToCsv(`${exportBaseName}-grupos.csv`, groupColumns, summary.groups);
                }
              }}
            >
              CSV
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              disabled={!hasData}
              startIcon={<Iconify icon="solar:document-bold-duotone" width={16} />}
              onClick={() => {
                if (tab === 'options') {
                  exportRowsToXlsx(
                    `${exportBaseName}-opcoes.xlsx`,
                    'Adicionais',
                    optionColumns,
                    summary.options
                  );
                } else {
                  exportRowsToXlsx(
                    `${exportBaseName}-grupos.xlsx`,
                    'Grupos',
                    groupColumns,
                    summary.groups
                  );
                }
              }}
            >
              Excel
            </Button>
          </Stack>
        }
      />

      {summary.configuredGroupsCount === 0 && !hasData ? (
        <ActionableEmptyState
          severity="info"
          icon="solar:add-circle-bold-duotone"
          title={t('menuAnalytics.complements.emptyNoGroupsTitle', {
            defaultValue: 'Nenhum grupo de adicionais cadastrado',
          })}
          description={t('menuAnalytics.complements.emptyNoGroupsDescription', {
            defaultValue:
              'Cadastre grupos de complementos nos produtos para aumentar o ticket médio do Cardápio Digital.',
          })}
          actionLabel={t('menuAnalytics.complements.goToProducts', {
            defaultValue: 'Gerenciar produtos',
          })}
          actionHref={paths.dashboard.products.list}
        />
      ) : (
        <>
          <Grid container spacing={2} sx={{ px: 2.5, pt: 2 }}>
            <Grid xs={12} sm={6} md={3}>
              <Box
                sx={(theme) => ({
                  p: 2,
                  borderRadius: 1.5,
                  bgcolor: varAlpha(theme.vars.palette.primary.mainChannel, 0.06),
                  border: `1px solid ${varAlpha(theme.vars.palette.primary.mainChannel, 0.16)}`,
                })}
              >
                <Typography variant="caption" color="text.secondary">
                  {t('menuAnalytics.complements.adoption', { defaultValue: 'Taxa de adesão' })}
                </Typography>
                <Typography variant="h5" sx={{ mt: 0.5 }}>
                  {summary.adoptionRatePercent !== null
                    ? fPercent(summary.adoptionRatePercent)
                    : '—'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {fNumber(summary.ordersWithComplements)} de {fNumber(summary.totalOrders)} pedidos
                </Typography>
              </Box>
            </Grid>

            <Grid xs={12} sm={6} md={3}>
              <Box
                sx={(theme) => ({
                  p: 2,
                  borderRadius: 1.5,
                  bgcolor: varAlpha(theme.vars.palette.success.mainChannel, 0.06),
                  border: `1px solid ${varAlpha(theme.vars.palette.success.mainChannel, 0.16)}`,
                })}
              >
                <Typography variant="caption" color="text.secondary">
                  {t('menuAnalytics.complements.ticketWith', {
                    defaultValue: 'Ticket médio COM adicionais',
                  })}
                </Typography>
                <Typography variant="h5" sx={{ mt: 0.5 }}>
                  {summary.avgTicketWithComplements !== null
                    ? fCurrency(summary.avgTicketWithComplements)
                    : '—'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {summary.complementsRevenueSharePercent !== null
                    ? t('menuAnalytics.complements.shareOfRevenue', {
                        rate: fPercent(summary.complementsRevenueSharePercent),
                        defaultValue: `${fPercent(summary.complementsRevenueSharePercent)} do subtotal online`,
                      })
                    : fCurrency(summary.complementsRevenue)}
                </Typography>
              </Box>
            </Grid>

            <Grid xs={12} sm={6} md={3}>
              <Box
                sx={(theme) => ({
                  p: 2,
                  borderRadius: 1.5,
                  bgcolor: varAlpha(theme.vars.palette.grey['500Channel'], 0.08),
                  border: `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
                })}
              >
                <Typography variant="caption" color="text.secondary">
                  {t('menuAnalytics.complements.ticketWithout', {
                    defaultValue: 'Ticket médio SEM adicionais',
                  })}
                </Typography>
                <Typography variant="h5" sx={{ mt: 0.5 }}>
                  {summary.avgTicketWithoutComplements !== null
                    ? fCurrency(summary.avgTicketWithoutComplements)
                    : '—'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {fNumber(summary.ordersWithoutComplements)} pedidos sem opcionais
                </Typography>
              </Box>
            </Grid>

            <Grid xs={12} sm={6} md={3}>
              <Box
                sx={(theme) => ({
                  p: 2,
                  borderRadius: 1.5,
                  bgcolor: varAlpha(theme.vars.palette.info.mainChannel, 0.06),
                  border: `1px solid ${varAlpha(theme.vars.palette.info.mainChannel, 0.16)}`,
                })}
              >
                <Typography variant="caption" color="text.secondary">
                  {t('menuAnalytics.complements.ticketLift', {
                    defaultValue: 'Ganho no ticket médio',
                  })}
                </Typography>
                <Typography
                  variant="h5"
                  color={
                    summary.ticketLiftAmount !== null && summary.ticketLiftAmount > 0
                      ? 'success.main'
                      : 'text.primary'
                  }
                  sx={{ mt: 0.5 }}
                >
                  {summary.ticketLiftAmount !== null
                    ? `${summary.ticketLiftAmount >= 0 ? '+' : ''}${fCurrency(summary.ticketLiftAmount)}`
                    : '—'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {summary.ticketLiftPercent !== null
                    ? `${summary.ticketLiftPercent >= 0 ? '+' : ''}${fPercent(summary.ticketLiftPercent)}`
                    : `Receita extra: ${  fCurrency(summary.complementsRevenue)}`}
                </Typography>
              </Box>
            </Grid>
          </Grid>

          <Divider sx={{ mt: 2.5 }} />

          {!hasData ? (
            <ActionableEmptyState
              severity="info"
              icon="solar:layers-minimalistic-bold-duotone"
              title={t('menuAnalytics.complements.emptyNoOrdersTitle', {
                defaultValue: 'Sem adicionais escolhidos no período',
              })}
              description={t('menuAnalytics.complements.emptyNoOrdersDescription', {
                defaultValue:
                  'Nenhum pedido online do período incluiu complementos pagos ou opcionais.',
              })}
            />
          ) : (
            <>
              <Tabs
                value={tab}
                onChange={(_, val: 'options' | 'groups') => {
                  setTab(val);
                  setPage(0);
                }}
                sx={{
                  px: 2.5,
                  boxShadow: (theme) => `inset 0 -2px 0 0 ${theme.vars.palette.divider}`,
                }}
              >
                <Tab
                  value="options"
                  label={t('menuAnalytics.complements.tabOptions', {
                    defaultValue: 'Por adicional',
                  })}
                  icon={
                    <Label variant={tab === 'options' ? 'filled' : 'soft'} color="primary">
                      {summary.options.length}
                    </Label>
                  }
                  iconPosition="end"
                />
                <Tab
                  value="groups"
                  label={t('menuAnalytics.complements.tabGroups', { defaultValue: 'Por grupo' })}
                  icon={
                    <Label variant={tab === 'groups' ? 'filled' : 'soft'} color="info">
                      {summary.groups.length}
                    </Label>
                  }
                  iconPosition="end"
                />
              </Tabs>

              <Scrollbar>
                {tab === 'options' ? (
                  <Table size="small" sx={{ minWidth: 720 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>
                          {t('menuAnalytics.complements.colOption', { defaultValue: 'Adicional' })}
                        </TableCell>
                        <TableCell>
                          {t('menuAnalytics.complements.colGroup', { defaultValue: 'Grupo' })}
                        </TableCell>
                        <TableCell align="right">
                          {t('menuAnalytics.complements.colSelections', { defaultValue: 'Escolhas' })}
                        </TableCell>
                        <TableCell align="right">
                          {t('menuAnalytics.complements.colQty', { defaultValue: 'Qtd vendida' })}
                        </TableCell>
                        <TableCell align="right">
                          {t('menuAnalytics.complements.colAvgPrice', { defaultValue: 'Preço médio' })}
                        </TableCell>
                        <TableCell align="right">
                          {t('menuAnalytics.complements.colRevenue', { defaultValue: 'Receita' })}
                        </TableCell>
                        <TableCell align="right" sx={{ width: 150 }}>
                          {t('menuAnalytics.complements.colShare', { defaultValue: 'Participação' })}
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {pagedOptions.map((row) => (
                        <TableRow key={row.key} hover>
                          <TableCell>
                            <Stack direction="row" alignItems="center" spacing={0.75}>
                              <Typography variant="subtitle2">{row.optionName}</Typography>
                              {!row.activeInCatalog && (
                                <Label variant="soft" color="default">
                                  {t('menuAnalytics.complements.inactiveBadge', {
                                    defaultValue: 'Inativo',
                                  })}
                                </Label>
                              )}
                            </Stack>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" color="text.secondary">
                              {row.groupName}
                            </Typography>
                          </TableCell>
                          <TableCell align="right">{fNumber(row.timesSelected)}</TableCell>
                          <TableCell align="right">{fNumber(row.totalQty)}</TableCell>
                          <TableCell align="right">{fCurrency(row.avgUnitPrice)}</TableCell>
                          <TableCell align="right">
                            <Typography variant="subtitle2">{fCurrency(row.revenue)}</Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Stack spacing={0.5} alignItems="flex-end">
                              <Typography variant="caption" fontWeight={600}>
                                {fPercent(row.sharePercent)}
                              </Typography>
                              <LinearProgress
                                variant="determinate"
                                value={Math.min(100, row.sharePercent)}
                                color="primary"
                                sx={{ width: 100, height: 5, borderRadius: 1 }}
                              />
                            </Stack>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <Table size="small" sx={{ minWidth: 640 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>
                          {t('menuAnalytics.complements.colGroup', { defaultValue: 'Grupo' })}
                        </TableCell>
                        <TableCell align="right">
                          {t('menuAnalytics.complements.colSelections', { defaultValue: 'Escolhas' })}
                        </TableCell>
                        <TableCell align="right">
                          {t('menuAnalytics.complements.colQty', { defaultValue: 'Qtd vendida' })}
                        </TableCell>
                        <TableCell align="right">
                          {t('menuAnalytics.complements.colRevenue', { defaultValue: 'Receita' })}
                        </TableCell>
                        <TableCell align="right" sx={{ width: 160 }}>
                          {t('menuAnalytics.complements.colShare', { defaultValue: 'Participação' })}
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {pagedGroups.map((row) => (
                        <TableRow key={row.groupId} hover>
                          <TableCell>
                            <Stack direction="row" alignItems="center" spacing={0.75}>
                              <Typography variant="subtitle2">{row.groupName}</Typography>
                              {!row.activeInCatalog && (
                                <Label variant="soft" color="default">
                                  {t('menuAnalytics.complements.inactiveBadge', {
                                    defaultValue: 'Inativo',
                                  })}
                                </Label>
                              )}
                            </Stack>
                          </TableCell>
                          <TableCell align="right">{fNumber(row.timesSelected)}</TableCell>
                          <TableCell align="right">{fNumber(row.totalQty)}</TableCell>
                          <TableCell align="right">
                            <Typography variant="subtitle2">{fCurrency(row.revenue)}</Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Stack spacing={0.5} alignItems="flex-end">
                              <Typography variant="caption" fontWeight={600}>
                                {fPercent(row.sharePercent)}
                              </Typography>
                              <LinearProgress
                                variant="determinate"
                                value={Math.min(100, row.sharePercent)}
                                color="info"
                                sx={{ width: 110, height: 5, borderRadius: 1 }}
                              />
                            </Stack>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Scrollbar>

              <TablePaginationCustom
                page={page}
                count={activeCount}
                rowsPerPage={rowsPerPage}
                onPageChange={(_, nextPage) => setPage(nextPage)}
                onRowsPerPageChange={(e) => {
                  setRowsPerPage(parseInt(e.target.value, 10));
                  setPage(0);
                }}
              />
            </>
          )}
        </>
      )}
    </Card>
  );
}
