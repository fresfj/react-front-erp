
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';

import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';
import InputAdornment from '@mui/material/InputAdornment';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fNumber, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { TablePaginationCustom } from 'src/components/table';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';
import { exportRowsToCsv, exportRowsToXlsx, type ExportColumn } from '../export-report';

import type {
  IngredientStockoutRow,
  ConsumptionSourceFilter,
  IngredientStockoutStatus,
} from '../bom-consumption';

// ----------------------------------------------------------------------

const STATUS_COLOR: Record<
  IngredientStockoutStatus,
  'error' | 'warning' | 'success' | 'default'
> = {
  out_of_stock: 'error',
  critical: 'error',
  warning: 'warning',
  healthy: 'success',
  no_consumption: 'default',
};

type Props = {
  rows: IngredientStockoutRow[];
  countsByStatus: Record<IngredientStockoutStatus, number>;
  sourceFilter: ConsumptionSourceFilter;
  onChangeSourceFilter: (next: ConsumptionSourceFilter) => void;
  targetDays: number;
  onChangeTargetDays: (next: number) => void;
};

export function IngredientStockoutCard({
  rows,
  countsByStatus,
  sourceFilter,
  onChangeSourceFilter,
  targetDays,
  onChangeTargetDays,
}: Props) {
  const { t } = useTranslate('common');

  const [statusTab, setStatusTab] = useState<'all' | IngredientStockoutStatus>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const statusLabel = (st: IngredientStockoutStatus): string => {
    const fallbacks: Record<IngredientStockoutStatus, string> = {
      out_of_stock: 'Sem estoque',
      critical: 'Crítico (≤ 3d)',
      warning: 'Atenção (≤ 7d)',
      healthy: 'Confortável',
      no_consumption: 'Sem consumo',
    };
    const keyMap: Record<IngredientStockoutStatus, string> = {
      out_of_stock: 'productionBom.stockout.tabOutOfStock',
      critical: 'productionBom.stockout.tabCritical',
      warning: 'productionBom.stockout.tabWarning',
      healthy: 'productionBom.stockout.tabHealthy',
      no_consumption: 'productionBom.stockout.noConsumption',
    };
    return t(keyMap[st], { defaultValue: fallbacks[st] });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusTab !== 'all' && row.status !== statusTab) return false;
      if (q) {
        const hay = `${row.ingredientName} ${row.sku} ${row.unit}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, search, statusTab]);

  const paginated = useMemo(
    () => filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [filtered, page, rowsPerPage]
  );

  const exportColumns: ExportColumn<IngredientStockoutRow>[] = [
    { header: 'Insumo', value: (r) => r.ingredientName },
    { header: 'SKU', value: (r) => r.sku },
    { header: 'Unidade', value: (r) => r.unit },
    { header: 'Estoque Atual', value: (r) => r.currentStock },
    { header: 'Estoque Mínimo', value: (r) => r.minStock },
    { header: 'Consumo Período', value: (r) => r.totalConsumed },
    { header: 'Média Diária', value: (r) => r.avgDailyConsumption },
    {
      header: 'Cobertura (dias)',
      value: (r) => (r.daysOfCoverage !== null ? r.daysOfCoverage : 'Sem consumo'),
    },
    { header: 'Status', value: (r) => statusLabel(r.status) },
    { header: `Sugestão Compra (${targetDays}d)`, value: (r) => r.suggestedBuyQty },
    { header: 'Custo Unitário Est. (R$)', value: (r) => r.effectiveUnitCost },
    { header: 'Custo Reposição Est. (R$)', value: (r) => r.estimatedRestockCost },
  ];

  const exportBaseName = `projecao-ruptura-compras-${targetDays}d-${dayjs().format('YYYY-MM-DD')}`;

  return (
    <Card>
      <CardHeader
        title={t('productionBom.stockout.title', {
          defaultValue: 'Projeção de Ruptura & Sugestão de Compra',
        })}
        subheader={t('productionBom.stockout.subheader', {
          defaultValue:
            'Cobertura estimada em dias com base no estoque atual dos lotes e consumo médio do período',
        })}
        action={
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <ScopeChip scope="all_channels" />
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              disabled={filtered.length === 0}
              startIcon={<Iconify icon="solar:file-text-bold-duotone" width={16} />}
              onClick={() => exportRowsToCsv(`${exportBaseName}.csv`, exportColumns, filtered)}
            >
              CSV
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              disabled={filtered.length === 0}
              startIcon={<Iconify icon="solar:document-bold-duotone" width={16} />}
              onClick={() =>
                exportRowsToXlsx(`${exportBaseName}.xlsx`, 'Reposicao', exportColumns, filtered)
              }
            >
              Excel
            </Button>
          </Stack>
        }
      />

      <Tabs
        value={statusTab}
        onChange={(_, val: 'all' | IngredientStockoutStatus) => {
          setStatusTab(val);
          setPage(0);
        }}
        variant="scrollable"
        scrollButtons="auto"
        sx={{
          px: 2.5,
          mt: 1,
          boxShadow: (theme) => `inset 0 -2px 0 0 ${theme.vars.palette.divider}`,
        }}
      >
        <Tab
          value="all"
          label={t('productionBom.stockout.tabAll', { defaultValue: 'Todos' })}
          icon={
            <Label variant={statusTab === 'all' ? 'filled' : 'soft'} color="default">
              {rows.length}
            </Label>
          }
          iconPosition="end"
        />
        {(
          ['out_of_stock', 'critical', 'warning', 'healthy'] as IngredientStockoutStatus[]
        ).map((st) => (
          <Tab
            key={st}
            value={st}
            label={statusLabel(st)}
            icon={
              <Label variant={statusTab === st ? 'filled' : 'soft'} color={STATUS_COLOR[st]}>
                {countsByStatus[st]}
              </Label>
            }
            iconPosition="end"
          />
        ))}
      </Tabs>

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ px: 2.5, py: 2 }}>
        <TextField
          size="small"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
          placeholder={t('productionBom.stockout.searchPlaceholder', {
            defaultValue: 'Buscar insumo ou SKU...',
          })}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
              </InputAdornment>
            ),
          }}
          sx={{ flexGrow: 1, maxWidth: { md: 320 } }}
        />

        <Select
          size="small"
          value={sourceFilter}
          onChange={(e) => {
            onChangeSourceFilter(e.target.value as ConsumptionSourceFilter);
            setPage(0);
          }}
          sx={{ minWidth: 210 }}
        >
          <MenuItem value="all">
            {t('productionBom.stockout.sourceAll', { defaultValue: 'Todas as origens' })}
          </MenuItem>
          <MenuItem value="sales_bom">
            {t('productionBom.stockout.sourceSales', { defaultValue: 'Vendas (Ficha Técnica)' })}
          </MenuItem>
          <MenuItem value="processing">
            {t('productionBom.stockout.sourceProcessing', { defaultValue: 'Beneficiamento' })}
          </MenuItem>
        </Select>

        <Select
          size="small"
          value={targetDays}
          onChange={(e) => onChangeTargetDays(Number(e.target.value))}
          sx={{ minWidth: 165 }}
        >
          {[7, 14, 30].map((d) => (
            <MenuItem key={d} value={d}>
              {t('productionBom.stockout.horizon', {
                days: d,
                defaultValue: `Cobrir ${d} dias`,
              })}
            </MenuItem>
          ))}
        </Select>
      </Stack>

      {filtered.length === 0 ? (
        <ActionableEmptyState
          severity="info"
          icon="solar:box-minimalistic-bold-duotone"
          title={t('productionBom.stockout.emptyTitle', {
            defaultValue: 'Nenhum insumo encontrado para este filtro',
          })}
          description={t('productionBom.stockout.emptyDescription', {
            defaultValue:
              'Cadastre insumos (Matéria-Prima) e vincule fichas técnicas aos produtos acabados para projetar a ruptura.',
          })}
          actionLabel={t('menuAnalytics.complements.goToProducts', {
            defaultValue: 'Gerenciar produtos',
          })}
          actionHref={paths.dashboard.products.list}
        />
      ) : (
        <>
          <Scrollbar>
            <Table size="small" sx={{ minWidth: 880 }}>
              <TableHead>
                <TableRow>
                  <TableCell>
                    {t('productionBom.stockout.colIngredient', {
                      defaultValue: 'Insumo / Semi-acabado',
                    })}
                  </TableCell>
                  <TableCell align="right">
                    {t('productionBom.stockout.colStock', { defaultValue: 'Estoque atual' })}
                  </TableCell>
                  <TableCell align="right">
                    {t('productionBom.stockout.colConsumed', { defaultValue: 'Consumo período' })}
                  </TableCell>
                  <TableCell align="right">
                    {t('productionBom.stockout.colAvgDay', { defaultValue: 'Média / dia' })}
                  </TableCell>
                  <TableCell align="right">
                    {t('productionBom.stockout.colCoverage', { defaultValue: 'Cobertura' })}
                  </TableCell>
                  <TableCell align="right">
                    {t('productionBom.stockout.colSuggestedBuy', {
                      defaultValue: 'Sugestão compra',
                    })}
                  </TableCell>
                  <TableCell align="right" />
                </TableRow>
              </TableHead>

              <TableBody>
                {paginated.map((row) => (
                  <TableRow key={row.ingredientId} hover>
                    <TableCell>
                      <ListItemText
                        primary={row.ingredientName}
                        secondary={`${row.sku ? `${row.sku} · ` : ''}${row.ingredientType === 'raw' ? 'Insumo' : 'Semi-acabado'}${row.minStock > 0 ? ` · Mín: ${fNumber(row.minStock)} ${row.unit}` : ''}`}
                        primaryTypographyProps={{ variant: 'subtitle2' }}
                        secondaryTypographyProps={{ variant: 'caption', color: 'text.secondary' }}
                      />
                    </TableCell>

                    <TableCell align="right">
                      <Typography
                        variant="subtitle2"
                        color={row.currentStock <= 0 ? 'error.main' : 'text.primary'}
                      >
                        {fNumber(row.currentStock)} {row.unit}
                      </Typography>
                    </TableCell>

                    <TableCell align="right">
                      <Typography variant="body2">
                        {fNumber(row.totalConsumed)} {row.unit}
                      </Typography>
                    </TableCell>

                    <TableCell align="right">
                      <Typography variant="body2" color="text.secondary">
                        {fNumber(row.avgDailyConsumption)} {row.unit}/d
                      </Typography>
                    </TableCell>

                    <TableCell align="right">
                      <Label variant="soft" color={STATUS_COLOR[row.status]}>
                        {row.status === 'out_of_stock'
                          ? 'Sem estoque'
                          : row.daysOfCoverage !== null
                            ? `${row.daysOfCoverage.toFixed(1)} dias`
                            : 'Sem consumo'}
                      </Label>
                    </TableCell>

                    <TableCell align="right">
                      {row.suggestedBuyQty > 0 ? (
                        <Stack alignItems="flex-end" spacing={0}>
                          <Typography variant="subtitle2" color="primary.main">
                            {fNumber(row.suggestedBuyQty)} {row.unit}
                          </Typography>
                          {row.estimatedRestockCost > 0 && (
                            <Typography variant="caption" color="text.secondary">
                              {fCurrency(row.estimatedRestockCost)}
                            </Typography>
                          )}
                        </Stack>
                      ) : (
                        <Typography variant="caption" color="text.disabled">
                          —
                        </Typography>
                      )}
                    </TableCell>

                    <TableCell align="right">
                      <Button
                        component={RouterLink}
                        href={paths.dashboard.batches.create}
                        size="small"
                        color="inherit"
                      >
                        {t('productionBom.stockout.newBatch', { defaultValue: 'Dar entrada' })}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Scrollbar>

          <TablePaginationCustom
            page={page}
            count={filtered.length}
            rowsPerPage={rowsPerPage}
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
