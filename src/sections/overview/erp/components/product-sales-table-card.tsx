
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';

import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';
import InputAdornment from '@mui/material/InputAdornment';

import { paths } from 'src/routes/paths';

import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { TableHeadCustom, TablePaginationCustom } from 'src/components/table';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';
import { exportRowsToCsv, exportRowsToXlsx, type ExportColumn } from '../export-report';

import type {
  ProductGroupTotals,
  ProductPerformanceGroup,
  ProductSalesPerformanceRow,
} from '../product-sales-analytics';

// ----------------------------------------------------------------------

type SortKey =
  | 'productName'
  | 'menuPrice'
  | 'qtySold'
  | 'revenue'
  | 'revenueSharePercent'
  | 'marginPercent';

const GROUP_COLOR: Record<ProductPerformanceGroup, 'success' | 'info' | 'warning'> = {
  champion: 'success',
  promising: 'info',
  low_result: 'warning',
};

type Props = {
  rows: ProductSalesPerformanceRow[];
  groupTotals: Record<ProductPerformanceGroup, ProductGroupTotals>;
  id?: string;
};

export function ProductSalesTableCard({ rows, groupTotals, id = 'products-sales' }: Props) {
  const { t } = useTranslate('common');

  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | ProductPerformanceGroup>('all');
  const [orderBy, setOrderBy] = useState<SortKey>('revenue');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const groupLabel = (group: ProductPerformanceGroup): string => {
    if (group === 'champion') {
      return t('dashboardAnalytics.groups.champion', { defaultValue: 'Campeão' });
    }
    if (group === 'promising') {
      return t('dashboardAnalytics.groups.promising', { defaultValue: 'Promissor' });
    }
    return t('dashboardAnalytics.groups.low_result', { defaultValue: 'Pouco resultado' });
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (groupFilter !== 'all' && row.group !== groupFilter) return false;
      if (!query) return true;
      return (
        row.productName.toLowerCase().includes(query) ||
        row.productSku.toLowerCase().includes(query)
      );
    });
  }, [groupFilter, rows, search]);

  const sorted = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      let cmp = 0;
      if (orderBy === 'productName') {
        cmp = a.productName.localeCompare(b.productName, 'pt-BR');
      } else {
        const av = Number(a[orderBy] ?? 0);
        const bv = Number(b[orderBy] ?? 0);
        cmp = av - bv;
      }
      return order === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [filtered, order, orderBy]);

  const paginated = useMemo(
    () => sorted.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [page, rowsPerPage, sorted]
  );

  const handleSort = (colId: string) => {
    const key = colId as SortKey;
    if (key === orderBy) {
      setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setOrderBy(key);
      setOrder(key === 'productName' ? 'asc' : 'desc');
    }
    setPage(0);
  };

  const exportColumns: ExportColumn<ProductSalesPerformanceRow>[] = [
    { header: 'Produto', value: (r) => r.productName },
    { header: 'SKU', value: (r) => r.productSku || '' },
    { header: 'Grupo', value: (r) => groupLabel(r.group) },
    { header: 'Preço Cardápio (R$)', value: (r) => r.menuPrice ?? 0 },
    { header: 'Unidades', value: (r) => r.qtySold },
    { header: 'Unidade', value: (r) => r.unit },
    { header: 'Faturamento (R$)', value: (r) => r.revenue },
    { header: '% das Vendas', value: (r) => r.revenueSharePercent },
    { header: 'Lucro Bruto (R$)', value: (r) => r.grossProfit },
    { header: 'Margem (%)', value: (r) => r.marginPercent },
  ];

  const handleExport = (format: 'csv' | 'xlsx') => {
    const stamp = dayjs().format('YYYY-MM-DD');
    if (format === 'csv') {
      exportRowsToCsv(`vendas-por-produto-${stamp}.csv`, exportColumns, sorted);
    } else {
      exportRowsToXlsx(`vendas-por-produto-${stamp}.xlsx`, 'Vendas Produtos', exportColumns, sorted);
    }
  };

  const headLabel = [
    { id: 'productName', label: t('dashboardAnalytics.productTable.colProduct', { defaultValue: 'Produto' }) },
    { id: 'group', label: t('dashboardAnalytics.productTable.colGroup', { defaultValue: 'Grupo' }) },
    {
      id: 'menuPrice',
      label: t('dashboardAnalytics.productTable.colMenuPrice', { defaultValue: 'Preço Cardápio' }),
      align: 'right',
    },
    {
      id: 'qtySold',
      label: t('dashboardAnalytics.productTable.colUnits', { defaultValue: 'Unidades' }),
      align: 'right',
    },
    {
      id: 'revenue',
      label: t('dashboardAnalytics.productTable.colRevenue', { defaultValue: 'Faturamento' }),
      align: 'right',
    },
    {
      id: 'revenueSharePercent',
      label: t('dashboardAnalytics.productTable.colShare', { defaultValue: '% Vendas' }),
      align: 'right',
    },
    {
      id: 'marginPercent',
      label: t('dashboardAnalytics.productTable.colMargin', { defaultValue: 'Margem' }),
      align: 'right',
    },
  ];

  return (
    <Card id={id}>
      <CardHeader
        title={
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <span>
              {t('dashboardAnalytics.productTable.title', { defaultValue: 'Vendas por Produto' })}
            </span>
            <ScopeChip scope="all_channels" />
          </Stack>
        }
        subheader={t('dashboardAnalytics.productTable.subtitle', {
          defaultValue:
            'Classificação de mix (Campeões, Promissores e Pouco resultado), faturamento e margem',
        })}
        action={
          rows.length > 0 ? (
            <Stack direction="row" spacing={1}>
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={<Iconify icon="solar:export-bold" width={16} />}
                onClick={() => handleExport('csv')}
              >
                {t('dashboardAnalytics.productTable.exportCsv', { defaultValue: 'CSV' })}
              </Button>
              <Button
                size="small"
                variant="soft"
                color="primary"
                startIcon={<Iconify icon="solar:file-download-bold" width={16} />}
                onClick={() => handleExport('xlsx')}
              >
                {t('dashboardAnalytics.productTable.exportXlsx', { defaultValue: 'XLSX' })}
              </Button>
            </Stack>
          ) : undefined
        }
        sx={{ mb: 1 }}
      />

      {rows.length === 0 ? (
        <ActionableEmptyState
          title={t('dashboardAnalytics.productTable.emptyTitle', {
            defaultValue: 'Nenhuma venda de produto neste período',
          })}
          description={t('dashboardAnalytics.productTable.emptyDescription', {
            defaultValue:
              'Quando houver vendas concluídas, você verá o ranking completo com classificação de mix e exportação.',
          })}
          actionLabel={t('dashboardAnalytics.productTable.emptyCta', { defaultValue: 'Abrir PDV' })}
          actionHref={paths.dashboard.pos.checkout}
        />
      ) : (
        <>
          <Tabs
            value={groupFilter}
            onChange={(_, next: 'all' | ProductPerformanceGroup) => {
              setGroupFilter(next);
              setPage(0);
            }}
            sx={{ px: 2.5, boxShadow: (theme) => `inset 0 -2px 0 0 ${theme.vars.palette.divider}` }}
          >
            <Tab
              value="all"
              label={t('dashboardAnalytics.groups.all', { defaultValue: 'Todos' })}
              icon={
                <Label variant={groupFilter === 'all' ? 'filled' : 'soft'} color="default">
                  {rows.length}
                </Label>
              }
              iconPosition="end"
            />
            <Tab
              value="champion"
              label={t('dashboardAnalytics.groups.champions', { defaultValue: 'Campeões' })}
              icon={
                <Label variant={groupFilter === 'champion' ? 'filled' : 'soft'} color="success">
                  {groupTotals.champion.count}
                </Label>
              }
              iconPosition="end"
            />
            <Tab
              value="promising"
              label={t('dashboardAnalytics.groups.promising', { defaultValue: 'Promissor' })}
              icon={
                <Label variant={groupFilter === 'promising' ? 'filled' : 'soft'} color="info">
                  {groupTotals.promising.count}
                </Label>
              }
              iconPosition="end"
            />
            <Tab
              value="low_result"
              label={t('dashboardAnalytics.groups.low_result', { defaultValue: 'Pouco resultado' })}
              icon={
                <Label variant={groupFilter === 'low_result' ? 'filled' : 'soft'} color="warning">
                  {groupTotals.low_result.count}
                </Label>
              }
              iconPosition="end"
            />
          </Tabs>

          <Stack sx={{ p: 2.5, pb: 1.5 }}>
            <TextField
              size="small"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder={t('dashboardAnalytics.productTable.searchPlaceholder', {
                defaultValue: 'Buscar por nome ou SKU...',
              })}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
                  </InputAdornment>
                ),
              }}
              sx={{ maxWidth: 360 }}
            />
          </Stack>

          <Scrollbar>
            <Table sx={{ minWidth: 760 }}>
              <TableHeadCustom
                order={order}
                orderBy={orderBy}
                headLabel={headLabel}
                onSort={(colId) => {
                  if (colId !== 'group') handleSort(colId);
                }}
              />
              <TableBody>
                {paginated.map((row) => (
                  <TableRow key={row.productId || row.productSku || row.productName} hover>
                    <TableCell>
                      <ListItemText
                        primary={row.productName}
                        secondary={row.productSku || '—'}
                        primaryTypographyProps={{ variant: 'subtitle2' }}
                        secondaryTypographyProps={{ variant: 'caption' }}
                      />
                    </TableCell>
                    <TableCell>
                      <Label variant="soft" color={GROUP_COLOR[row.group]}>
                        {groupLabel(row.group)}
                      </Label>
                    </TableCell>
                    <TableCell align="right">
                      {row.menuPrice !== null ? fCurrency(row.menuPrice) : '—'}
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle2">
                        {fNumber(row.qtySold)} {row.unit}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle2">{fCurrency(row.revenue)}</Typography>
                    </TableCell>
                    <TableCell align="right">{fPercent(row.revenueSharePercent)}</TableCell>
                    <TableCell align="right">
                      <Label
                        variant="soft"
                        color={row.marginPercent >= 30 ? 'success' : 'warning'}
                      >
                        {fPercent(row.marginPercent)}
                      </Label>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Scrollbar>

          <TablePaginationCustom
            page={page}
            count={sorted.length}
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
