
import dayjs from 'dayjs';

import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';

import { fNumber } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';

import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';
import { exportRowsToCsv, exportRowsToXlsx, type ExportColumn } from '../export-report';

import type { DailyConsumptionRow, DailyConsumptionColumn } from '../bom-consumption';

// ----------------------------------------------------------------------

type Props = {
  columns: DailyConsumptionColumn[];
  rows: DailyConsumptionRow[];
};

export function DailyIngredientConsumptionCard({ columns, rows }: Props) {
  const { t } = useTranslate('common');

  // Show up to last 14 days inline so the horizontal matrix stays scannable (full export includes all days)
  const visibleColumns = columns.slice(-14);

  const exportColumns: ExportColumn<DailyConsumptionRow>[] = [
    { header: 'Insumo', value: (r) => r.ingredientName },
    { header: 'Unidade', value: (r) => r.unit },
    ...columns.map((col) => ({
      header: col.label,
      value: (r: DailyConsumptionRow) => r.byDate[col.date] || 0,
    })),
    { header: 'Total Período', value: (r) => r.total },
  ];

  const exportBaseName = `consumo-diario-insumos-${dayjs().format('YYYY-MM-DD')}`;

  return (
    <Card>
      <CardHeader
        title={t('productionBom.dailyMatrix.title', {
          defaultValue: 'Consumo Diário de Insumos (Dia × Insumo)',
        })}
        subheader={t('productionBom.dailyMatrix.subheader', {
          defaultValue:
            'Quantidade consumida por dia conforme origem selecionada (Vendas × Ficha Técnica e/ou Beneficiamento)',
        })}
        action={
          <Stack direction="row" spacing={1} alignItems="center">
            <ScopeChip scope="all_channels" />
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              disabled={rows.length === 0}
              startIcon={<Iconify icon="solar:file-text-bold-duotone" width={16} />}
              onClick={() => exportRowsToCsv(`${exportBaseName}.csv`, exportColumns, rows)}
            >
              CSV
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              disabled={rows.length === 0}
              startIcon={<Iconify icon="solar:document-bold-duotone" width={16} />}
              onClick={() =>
                exportRowsToXlsx(`${exportBaseName}.xlsx`, 'ConsumoDiario', exportColumns, rows)
              }
            >
              Excel
            </Button>
          </Stack>
        }
      />

      {rows.length === 0 ? (
        <ActionableEmptyState
          severity="info"
          icon="solar:calendar-mark-bold-duotone"
          title={t('productionBom.dailyMatrix.emptyTitle', {
            defaultValue: 'Sem consumo de insumos registrado no período',
          })}
          description={t('productionBom.dailyMatrix.emptyDescription', {
            defaultValue:
              'Cadastre fichas técnicas nos produtos vendidos ou registre ordens de beneficiamento para acompanhar o consumo diário.',
          })}
          actionLabel={t('menuAnalytics.complements.goToProducts', {
            defaultValue: 'Gerenciar produtos',
          })}
          actionHref={paths.dashboard.products.list}
        />
      ) : (
        <Scrollbar sx={{ mt: 2 }}>
          <Table size="small" sx={{ minWidth: 720 }}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ minWidth: 200, position: 'sticky', left: 0, zIndex: 2, bgcolor: 'background.neutral' }}>
                  {t('productionBom.dailyMatrix.colIngredient', { defaultValue: 'Insumo' })}
                </TableCell>
                {visibleColumns.map((col) => (
                  <TableCell key={col.date} align="right" sx={{ minWidth: 68 }}>
                    {col.label}
                  </TableCell>
                ))}
                <TableCell align="right" sx={{ minWidth: 110, fontWeight: 700 }}>
                  {t('productionBom.dailyMatrix.colTotal', { defaultValue: 'Total período' })}
                </TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {rows.slice(0, 15).map((row) => (
                <TableRow key={row.ingredientId} hover>
                  <TableCell
                    sx={{
                      position: 'sticky',
                      left: 0,
                      zIndex: 1,
                      bgcolor: 'background.paper',
                    }}
                  >
                    <Typography variant="subtitle2" noWrap>
                      {row.ingredientName}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {row.unit}
                    </Typography>
                  </TableCell>

                  {visibleColumns.map((col) => {
                    const val = row.byDate[col.date] || 0;
                    return (
                      <TableCell
                        key={col.date}
                        align="right"
                        sx={(theme) => ({
                          bgcolor:
                            val > 0
                              ? varAlpha(theme.vars.palette.primary.mainChannel, 0.06)
                              : undefined,
                        })}
                      >
                        <Typography
                          variant="body2"
                          color={val > 0 ? 'text.primary' : 'text.disabled'}
                          fontWeight={val > 0 ? 600 : 400}
                        >
                          {val > 0 ? fNumber(val) : '—'}
                        </Typography>
                      </TableCell>
                    );
                  })}

                  <TableCell align="right">
                    <Typography variant="subtitle2" color="primary.main">
                      {fNumber(row.total)} {row.unit}
                    </Typography>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Scrollbar>
      )}
    </Card>
  );
}
