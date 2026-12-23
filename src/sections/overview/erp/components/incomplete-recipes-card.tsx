
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';
import LinearProgress from '@mui/material/LinearProgress';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fNumber, fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';

import type { IncompleteRecipeProductRow } from '../bom-consumption';

// ----------------------------------------------------------------------

type Props = {
  incompleteRecipes: IncompleteRecipeProductRow[];
  soldProductsCount: number;
  soldProductsWithRecipeCount: number;
  recipeRevenueCoveragePercent: number | null;
};

export function IncompleteRecipesCard({
  incompleteRecipes,
  soldProductsCount,
  soldProductsWithRecipeCount,
  recipeRevenueCoveragePercent,
}: Props) {
  const { t } = useTranslate('common');

  const coverage = recipeRevenueCoveragePercent ?? 0;
  const barColor = coverage >= 80 ? 'success' : coverage >= 40 ? 'warning' : 'error';

  return (
    <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardHeader
        title={t('productionBom.incomplete.title', {
          defaultValue: 'Cobertura de Fichas Técnicas (BOM)',
        })}
        subheader={t('productionBom.incomplete.subheader', {
          defaultValue:
            'Produtos acabados vendidos no período que ainda não possuem ficha técnica cadastrada',
        })}
        action={<ScopeChip scope="all_channels" />}
      />

      {soldProductsCount === 0 ? (
        <ActionableEmptyState
          severity="info"
          icon="solar:clipboard-list-bold-duotone"
          title={t('productionBom.incomplete.noSalesTitle', {
            defaultValue: 'Sem vendas de produtos acabados no período',
          })}
          description={t('productionBom.incomplete.noSalesDescription', {
            defaultValue:
              'Assim que houver vendas no período, o painel mostrará quais itens ainda precisam de ficha técnica.',
          })}
        />
      ) : (
        <Stack spacing={2} sx={{ p: 2.5, flexGrow: 1 }}>
          <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.75 }}>
              <Typography variant="subtitle2">
                {t('productionBom.incomplete.revenueCoverage', {
                  defaultValue: 'Receita com ficha técnica',
                })}
              </Typography>
              <Label variant="soft" color={barColor}>
                {fPercent(coverage)}
              </Label>
            </Stack>
            <LinearProgress
              variant="determinate"
              value={Math.min(100, coverage)}
              color={barColor}
              sx={{ height: 8, borderRadius: 1 }}
            />
            <Typography variant="caption" color="text.secondary" sx={{ mt: 0.75, display: 'block' }}>
              {t('productionBom.incomplete.productsCoverage', {
                withRecipe: soldProductsWithRecipeCount,
                total: soldProductsCount,
                defaultValue: `${soldProductsWithRecipeCount} de ${soldProductsCount} produtos vendidos com ficha`,
              })}
            </Typography>
          </Box>

          {incompleteRecipes.length === 0 ? (
            <ActionableEmptyState
              severity="info"
              icon="solar:check-circle-bold-duotone"
              title={t('productionBom.incomplete.allCoveredTitle', {
                defaultValue: '100% dos produtos vendidos têm ficha técnica!',
              })}
              description={t('productionBom.incomplete.allCoveredDescription', {
                defaultValue:
                  'Todas as vendas do período já estão conectadas à projeção de consumo e ruptura de insumos.',
              })}
              sx={{ mx: 0, my: 0 }}
            />
          ) : (
            <Scrollbar sx={{ maxHeight: 340 }}>
              <Stack divider={<Divider sx={{ borderStyle: 'dashed' }} />}>
                {incompleteRecipes.slice(0, 10).map((item) => (
                  <Stack
                    key={item.productId}
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                    spacing={1.5}
                    sx={{ py: 1.25 }}
                  >
                    <ListItemText
                      primary={item.productName}
                      secondary={`${item.category} · ${fNumber(item.qtySold)} un · ${fCurrency(item.revenue)} (${fPercent(item.revenueSharePercent)})`}
                      primaryTypographyProps={{ variant: 'subtitle2', noWrap: true }}
                      secondaryTypographyProps={{ variant: 'caption', color: 'text.secondary', noWrap: true }}
                    />

                    <Button
                      component={RouterLink}
                      href={`${paths.dashboard.products.edit(item.productId)}#recipe`}
                      size="small"
                      variant="soft"
                      color="warning"
                      startIcon={<Iconify icon="solar:document-add-bold-duotone" width={16} />}
                      sx={{ flexShrink: 0 }}
                    >
                      {t('productionBom.incomplete.registerRecipe', {
                        defaultValue: 'Cadastrar ficha',
                      })}
                    </Button>
                  </Stack>
                ))}
              </Stack>
            </Scrollbar>
          )}
        </Stack>
      )}
    </Card>
  );
}
