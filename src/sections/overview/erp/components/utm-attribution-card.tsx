
import dayjs from 'dayjs';
import { useState } from 'react';

import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import TableRow from '@mui/material/TableRow';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';

import { fNumber, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { TablePaginationCustom } from 'src/components/table';

import { buildSampleUtmUrl } from 'src/sections/public-store/public-utm';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';
import { exportRowsToCsv, exportRowsToXlsx, type ExportColumn } from '../export-report';

import type { UtmGroupRow, UtmAttributionSummary } from '../utm-analytics';

// ----------------------------------------------------------------------

type Props = {
  summary: UtmAttributionSummary;
  storeSlug: string | null;
  id?: string;
};

export function UtmAttributionCard({ summary, storeSlug, id = 'utm-origin' }: Props) {
  const { t } = useTranslate('common');

  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(5);

  const paginated = summary.rows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);

  const handleCopySampleUtm = async () => {
    if (!storeSlug || typeof window === 'undefined') return;
    const url = buildSampleUtmUrl(window.location.origin, storeSlug);
    try {
      await navigator.clipboard.writeText(url);
      toast.success(
        t('dashboardAnalytics.utm.copiedToast', {
          defaultValue: 'Link com UTM copiado! Cole na bio do Instagram ou campanhas.',
        })
      );
    } catch {
      toast.info(url);
    }
  };

  const exportColumns: ExportColumn<UtmGroupRow>[] = [
    { header: 'Origem (Source)', value: (r) => r.source },
    { header: 'Meio (Medium)', value: (r) => r.medium },
    { header: 'Campanha', value: (r) => r.campaign },
    { header: 'Pedidos', value: (r) => r.ordersCount },
    { header: 'Receita (R$)', value: (r) => r.revenue },
    { header: 'Ticket Médio (R$)', value: (r) => r.avgTicket },
  ];

  const handleExport = (format: 'csv' | 'xlsx') => {
    const stamp = dayjs().format('YYYY-MM-DD');
    if (format === 'csv') {
      exportRowsToCsv(`origem-utm-${stamp}.csv`, exportColumns, summary.rows);
    } else {
      exportRowsToXlsx(`origem-utm-${stamp}.xlsx`, 'Origem UTM', exportColumns, summary.rows);
    }
  };

  return (
    <Card id={id}>
      <CardHeader
        title={
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <span>
              {t('dashboardAnalytics.utm.title', { defaultValue: 'Origem & Campanhas (UTM)' })}
            </span>
            <ScopeChip scope="digital_only" />
          </Stack>
        }
        subheader={t('dashboardAnalytics.utm.subtitle', {
          withUtm: summary.ordersWithUtm,
          total: summary.totalDigitalOrders,
          pct: summary.utmCoveragePercent,
          defaultValue: `${summary.ordersWithUtm} pedido(s) com UTM de ${summary.totalDigitalOrders} pedido(s) digitais (${summary.utmCoveragePercent}%)`,
        })}
        action={
          summary.rows.length > 0 ? (
            <Stack direction="row" spacing={1}>
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={<Iconify icon="solar:export-bold" width={16} />}
                onClick={() => handleExport('csv')}
              >
                CSV
              </Button>
              <Button
                size="small"
                variant="soft"
                color="primary"
                startIcon={<Iconify icon="solar:file-download-bold" width={16} />}
                onClick={() => handleExport('xlsx')}
              >
                XLSX
              </Button>
            </Stack>
          ) : undefined
        }
        sx={{ mb: 1 }}
      />

      {summary.ordersWithUtm === 0 ? (
        <ActionableEmptyState
          severity={summary.totalDigitalOrders > 0 ? 'warning' : 'info'}
          icon="solar:link-round-angle-bold-duotone"
          title={t('dashboardAnalytics.utm.emptyTitle', {
            defaultValue: 'Nenhum pedido com rastreamento UTM no período',
          })}
          description={t('dashboardAnalytics.utm.emptyDescription', {
            defaultValue:
              'Use links com utm_source, utm_medium e utm_campaign na bio do Instagram, WhatsApp e anúncios para medir o retorno de cada canal.',
          })}
          actionLabel={
            storeSlug
              ? t('dashboardAnalytics.utm.copySampleCta', {
                  defaultValue: 'Copiar link da loja com UTM de exemplo',
                })
              : t('dashboardAnalytics.utm.configureStoreCta', {
                  defaultValue: 'Configurar loja online',
                })
          }
          actionIcon={storeSlug ? 'solar:copy-bold' : 'eva:arrow-ios-forward-fill'}
          actionHref={storeSlug ? undefined : paths.dashboard.account.onlineStore}
          onAction={storeSlug ? handleCopySampleUtm : undefined}
        />
      ) : (
        <>
          <Scrollbar>
            <Table sx={{ minWidth: 640 }}>
              <TableHead>
                <TableRow>
                  <TableCell>
                    {t('dashboardAnalytics.utm.colSource', { defaultValue: 'Origem (Source)' })}
                  </TableCell>
                  <TableCell>
                    {t('dashboardAnalytics.utm.colMedium', { defaultValue: 'Meio (Medium)' })}
                  </TableCell>
                  <TableCell>
                    {t('dashboardAnalytics.utm.colCampaign', { defaultValue: 'Campanha' })}
                  </TableCell>
                  <TableCell align="right">
                    {t('dashboardAnalytics.utm.colOrders', { defaultValue: 'Pedidos' })}
                  </TableCell>
                  <TableCell align="right">
                    {t('dashboardAnalytics.utm.colRevenue', { defaultValue: 'Receita' })}
                  </TableCell>
                  <TableCell align="right">
                    {t('dashboardAnalytics.utm.colTicket', { defaultValue: 'Ticket Médio' })}
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {paginated.map((row) => (
                  <TableRow key={row.key} hover>
                    <TableCell>
                      <Typography variant="subtitle2">{row.source}</Typography>
                    </TableCell>
                    <TableCell>{row.medium}</TableCell>
                    <TableCell>{row.campaign}</TableCell>
                    <TableCell align="right">{fNumber(row.ordersCount)}</TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle2">{fCurrency(row.revenue)}</Typography>
                    </TableCell>
                    <TableCell align="right">{fCurrency(row.avgTicket)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Scrollbar>

          <TablePaginationCustom
            page={page}
            count={summary.rows.length}
            rowsPerPage={rowsPerPage}
            rowsPerPageOptions={[5, 10, 25]}
            onPageChange={(_, nextPage) => setPage(nextPage)}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(parseInt(e.target.value, 10));
              setPage(0);
            }}
          />
        </>
      )}
    </Card>
  );
}
