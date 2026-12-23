
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';

import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';
import InputAdornment from '@mui/material/InputAdornment';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { TableHeadCustom, TablePaginationCustom } from 'src/components/table';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';
import { exportRowsToCsv, exportRowsToXlsx, type ExportColumn } from '../export-report';

import type { MenuProductQuadrant, MenuProductConversionRow } from '../menu-analytics';

// ----------------------------------------------------------------------

type SortKey =
  | 'productName'
  | 'views'
  | 'addToCart'
  | 'qtySold'
  | 'conversionRate'
  | 'revenue';

export const QUADRANT_COLOR: Record<MenuProductQuadrant, 'success' | 'error' | 'info' | 'warning'> =
  {
    champion: 'success',
    high_views_low_conversion: 'error',
    promising: 'info',
    low_result: 'warning',
  };

type Props = {
  rows: MenuProductConversionRow[];
  countsByQuadrant: Record<MenuProductQuadrant, number>;
  categories: string[];
  quadrantFilter: 'all' | MenuProductQuadrant;
  onChangeQuadrantFilter: (next: 'all' | MenuProductQuadrant) => void;
  id?: string;
};

export function MenuProductConversionTableCard({
  rows,
  countsByQuadrant,
  categories,
  quadrantFilter,
  onChangeQuadrantFilter,
  id = 'menu-product-conversion',
}: Props) {
  const { t } = useTranslate('common');

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [orderBy, setOrderBy] = useState<SortKey>('revenue');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const quadrantLabel = (q: MenuProductQuadrant): string => {
    const fallbacks: Record<MenuProductQuadrant, string> = {
      champion: 'Campeões',
      high_views_low_conversion: 'Alta visita / Baixa conversão',
      promising: 'Promissores',
      low_result: 'Pouco resultado',
    };
    return t(`menuAnalytics.quadrants.${q}`, { defaultValue: fallbacks[q] });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (quadrantFilter !== 'all' && row.quadrant !== quadrantFilter) return false;
      if (categoryFilter !== 'all' && row.category !== categoryFilter) return false;
      if (q) {
        const hay = `${row.productName} ${row.sku} ${row.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [categoryFilter, quadrantFilter, rows, search]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    list.sort((a, b) => {
      let cmp = 0;
      if (orderBy === 'productName') {
        cmp = a.productName.localeCompare(b.productName, 'pt-BR');
      } else if (orderBy === 'conversionRate') {
        cmp = (a.conversionRate ?? -1) - (b.conversionRate ?? -1);
      } else {
        cmp = a[orderBy] - b[orderBy];
      }
      return order === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [filtered, order, orderBy]);

  const paginated = useMemo(
    () => sorted.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [page, rowsPerPage, sorted]
  );

  const handleSort = (colId: string) => {
    const key = colId as SortKey;
    if (orderBy === key) {
      setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setOrderBy(key);
      setOrder(key === 'productName' ? 'asc' : 'desc');
    }
    setPage(0);
  };

  const exportColumns: ExportColumn<MenuProductConversionRow>[] = [
    { header: t('menuAnalytics.table.colProduct', { defaultValue: 'Produto' }), value: (r) => r.productName },
    { header: 'SKU', value: (r) => r.sku },
    { header: 'Categoria', value: (r) => r.category },
    { header: t('menuAnalytics.table.colQuadrant', { defaultValue: 'Classificação' }), value: (r) => quadrantLabel(r.quadrant) },
    { header: t('menuAnalytics.table.colViews', { defaultValue: 'Visualizações' }), value: (r) => r.views },
    { header: t('menuAnalytics.table.colAddToCart', { defaultValue: 'Na sacola' }), value: (r) => r.addToCart },
    { header: 'Taxa sacola (%)', value: (r) => r.addToCartRate ?? '' },
    { header: 'Pedidos', value: (r) => r.ordersCount },
    { header: 'Qtd vendida', value: (r) => r.qtySold },
    { header: 'Conversão (%)', value: (r) => r.conversionRate ?? '' },
    { header: t('menuAnalytics.table.colRevenue', { defaultValue: 'Receita (R$)' }), value: (r) => r.revenue },
  ];

  const exportBaseName = `cardapio-conversao-${dayjs().format('YYYY-MM-DD')}`;

  const headLabel = [
    { id: 'productName', label: t('menuAnalytics.table.colProduct', { defaultValue: 'Produto' }) },
    { id: 'quadrant', label: t('menuAnalytics.table.colQuadrant', { defaultValue: 'Classificação' }) },
    { id: 'views', label: t('menuAnalytics.table.colViews', { defaultValue: 'Visualizações' }), align: 'right' },
    { id: 'addToCart', label: t('menuAnalytics.table.colAddToCart', { defaultValue: 'Na sacola' }), align: 'right' },
    { id: 'qtySold', label: t('menuAnalytics.table.colOrders', { defaultValue: 'Pedidos / Qtd' }), align: 'right' },
    { id: 'conversionRate', label: t('menuAnalytics.table.colConversion', { defaultValue: 'Conversão' }), align: 'right' },
    { id: 'revenue', label: t('menuAnalytics.table.colRevenue', { defaultValue: 'Receita' }), align: 'right' },
    { id: 'actions', label: '', align: 'right' },
  ];

  return (
    <Card id={id}>
      <CardHeader
        title={t('menuAnalytics.table.title', {
          defaultValue: 'Visualização × Conversão por Produto',
        })}
        subheader={t('menuAnalytics.table.subheader', {
          defaultValue: 'Todos os itens ativos do Cardápio Digital (incluindo itens sem saída)',
        })}
        action={
          <Stack direction="row" spacing={1} alignItems="center">
            <ScopeChip scope="digital_only" />
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              disabled={sorted.length === 0}
              startIcon={<Iconify icon="solar:file-text-bold-duotone" width={16} />}
              onClick={() => exportRowsToCsv(`${exportBaseName}.csv`, exportColumns, sorted)}
            >
              {t('menuAnalytics.table.exportCsv', { defaultValue: 'CSV' })}
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              disabled={sorted.length === 0}
              startIcon={<Iconify icon="solar:document-bold-duotone" width={16} />}
              onClick={() =>
                exportRowsToXlsx(`${exportBaseName}.xlsx`, 'Cardapio', exportColumns, sorted)
              }
            >
              {t('menuAnalytics.table.exportXlsx', { defaultValue: 'Excel' })}
            </Button>
          </Stack>
        }
      />

      <Tabs
        value={quadrantFilter}
        onChange={(_, val: 'all' | MenuProductQuadrant) => {
          onChangeQuadrantFilter(val);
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
          label={t('menuAnalytics.quadrants.all', { defaultValue: 'Todos os itens' })}
          icon={
            <Label variant={quadrantFilter === 'all' ? 'filled' : 'soft'} color="default">
              {rows.length}
            </Label>
          }
          iconPosition="end"
        />
        {(
          ['champion', 'high_views_low_conversion', 'promising', 'low_result'] as MenuProductQuadrant[]
        ).map((qKey) => (
          <Tab
            key={qKey}
            value={qKey}
            label={quadrantLabel(qKey)}
            icon={
              <Label
                variant={quadrantFilter === qKey ? 'filled' : 'soft'}
                color={QUADRANT_COLOR[qKey]}
              >
                {countsByQuadrant[qKey]}
              </Label>
            }
            iconPosition="end"
          />
        ))}
      </Tabs>

      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ px: 2.5, py: 2 }}
      >
        <TextField
          size="small"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
          placeholder={t('menuAnalytics.table.searchPlaceholder', {
            defaultValue: 'Buscar por nome ou SKU...',
          })}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
              </InputAdornment>
            ),
          }}
          sx={{ flexGrow: 1, maxWidth: { sm: 340 } }}
        />

        <Select
          size="small"
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(0);
          }}
          sx={{ minWidth: 200 }}
        >
          <MenuItem value="all">
            {t('menuAnalytics.table.allCategories', { defaultValue: 'Todas as categorias' })}
          </MenuItem>
          {categories.map((cat) => (
            <MenuItem key={cat} value={cat}>
              {cat}
            </MenuItem>
          ))}
        </Select>
      </Stack>

      {sorted.length === 0 ? (
        <ActionableEmptyState
          severity="info"
          icon="solar:box-minimalistic-bold-duotone"
          title={t('menuAnalytics.table.emptyTitle', {
            defaultValue: 'Nenhum produto encontrado para este filtro',
          })}
          description={t('menuAnalytics.table.emptyDescription', {
            defaultValue:
              'Ajuste a busca, categoria ou classificação selecionada, ou publique produtos no Cardápio Digital.',
          })}
          actionLabel={t('menuAnalytics.complements.goToProducts', {
            defaultValue: 'Gerenciar produtos',
          })}
          actionHref={paths.dashboard.products.list}
        />
      ) : (
        <>
          <Scrollbar>
            <Table size="small" sx={{ minWidth: 860 }}>
              <TableHeadCustom
                order={order}
                orderBy={orderBy}
                headLabel={headLabel}
                onSort={(idCol) => {
                  if (idCol === 'quadrant' || idCol === 'actions') return;
                  handleSort(idCol);
                }}
              />

              <TableBody>
                {paginated.map((row) => (
                  <TableRow key={row.productId} hover>
                    <TableCell>
                      <Stack direction="row" alignItems="center" spacing={1.5}>
                        <Avatar
                          src={row.imageUrl}
                          alt={row.productName}
                          variant="rounded"
                          sx={{ width: 36, height: 36, bgcolor: 'background.neutral' }}
                        >
                          <Iconify icon="solar:cup-hot-bold-duotone" width={18} />
                        </Avatar>
                        <ListItemText
                          primary={
                            <Stack direction="row" alignItems="center" spacing={0.75}>
                              <Typography variant="subtitle2" noWrap>
                                {row.productName}
                              </Typography>
                              {!row.isOnlineActive && (
                                <Label variant="soft" color="default">
                                  {t('menuAnalytics.table.pausedBadge', {
                                    defaultValue: 'Fora do cardápio',
                                  })}
                                </Label>
                              )}
                            </Stack>
                          }
                          secondary={`${row.category}${row.sku ? ` · ${row.sku}` : ''} · ${fCurrency(row.salePrice)}`}
                          secondaryTypographyProps={{ variant: 'caption', color: 'text.secondary' }}
                        />
                      </Stack>
                    </TableCell>

                    <TableCell>
                      <Label variant="soft" color={QUADRANT_COLOR[row.quadrant]}>
                        {quadrantLabel(row.quadrant)}
                      </Label>
                    </TableCell>

                    <TableCell align="right">
                      <Typography variant="body2" fontWeight={row.views > 0 ? 600 : 400}>
                        {fNumber(row.views)}
                      </Typography>
                    </TableCell>

                    <TableCell align="right">
                      <Stack alignItems="flex-end" spacing={0}>
                        <Typography variant="body2">{fNumber(row.addToCart)}</Typography>
                        {row.addToCartRate !== null && (
                          <Typography variant="caption" color="text.secondary">
                            {fPercent(row.addToCartRate)}
                          </Typography>
                        )}
                      </Stack>
                    </TableCell>

                    <TableCell align="right">
                      <Stack alignItems="flex-end" spacing={0}>
                        <Typography variant="body2" fontWeight={600}>
                          {fNumber(row.ordersCount)} ped.
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {fNumber(row.qtySold)} un
                        </Typography>
                      </Stack>
                    </TableCell>

                    <TableCell align="right">
                      {row.conversionRate !== null ? (
                        <Label
                          variant="soft"
                          color={
                            row.conversionRate >= 15
                              ? 'success'
                              : row.conversionRate >= 5
                                ? 'info'
                                : 'warning'
                          }
                        >
                          {fPercent(row.conversionRate)}
                        </Label>
                      ) : row.directOrderOnly ? (
                        <Label variant="soft" color="info">
                          {t('menuAnalytics.table.directOrderBadge', {
                            defaultValue: 'Compra direta',
                          })}
                        </Label>
                      ) : (
                        <Typography variant="caption" color="text.disabled">
                          —
                        </Typography>
                      )}
                    </TableCell>

                    <TableCell align="right">
                      <Typography variant="subtitle2">{fCurrency(row.revenue)}</Typography>
                    </TableCell>

                    <TableCell align="right">
                      <Button
                        component={RouterLink}
                        href={paths.dashboard.products.edit(row.productId)}
                        size="small"
                        color="inherit"
                      >
                        {t('menuAnalytics.topBottom.editProduct', { defaultValue: 'Editar' })}
                      </Button>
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
