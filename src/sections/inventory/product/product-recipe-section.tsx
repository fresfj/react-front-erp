import type { Product, ProductRecipeItem } from 'src/api/firestore/products';

import { useMemo, useState, useEffect } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Collapse from '@mui/material/Collapse';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import Autocomplete from '@mui/material/Autocomplete';
import InputAdornment from '@mui/material/InputAdornment';

import { fPercent, fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';

import { sanitizeRecipeItems, calculateRecipeTheoreticalCost } from './recipe-cost';

// ----------------------------------------------------------------------

type Props = {
  currentProductId?: string;
  productUnit: string;
  salePrice?: number;
  candidates: Product[];
  value: ProductRecipeItem[];
  onChange: (next: ProductRecipeItem[]) => void;
  onApplyCostPrice: (costPrice: number) => void;
};

export function ProductRecipeSection({
  currentProductId,
  productUnit,
  salePrice,
  candidates,
  value,
  onChange,
  onApplyCostPrice,
}: Props) {
  const { t } = useTranslate('common');

  const [open, setOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#recipe') {
      return true;
    }
    return value.length > 0;
  });

  const [selectedCandidate, setSelectedCandidate] = useState<Product | null>(null);
  const [qtyInput, setQtyInput] = useState<string>('');

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#recipe') {
      setOpen(true);
      const timer = setTimeout(() => {
        document.getElementById('recipe')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, []);

  const sortedCandidates = useMemo(
    () =>
      [...candidates]
        .filter((p) => p.active && p.id !== currentProductId)
        .sort((a, b) => {
          // Raw ingredients first, then semi-finished/finished
          if (a.type !== b.type) return a.type === 'raw' ? -1 : 1;
          return a.name.localeCompare(b.name, 'pt-BR');
        }),
    [candidates, currentProductId]
  );

  const productsById = useMemo(() => {
    const map = new Map<string, Product>();
    candidates.forEach((p) => map.set(p.id, p));
    return map;
  }, [candidates]);

  const costSummary = useMemo(
    () => calculateRecipeTheoreticalCost(value, productsById),
    [productsById, value]
  );

  const estimatedMarginPercent = useMemo(() => {
    if (typeof salePrice !== 'number' || !Number.isFinite(salePrice) || salePrice <= 0) {
      return null;
    }
    if (costSummary.totalCost <= 0) return null;
    return Math.round(((salePrice - costSummary.totalCost) / salePrice) * 1000) / 10;
  }, [costSummary.totalCost, salePrice]);

  const handleAdd = () => {
    if (!selectedCandidate) return;
    const parsed = Number(String(qtyInput).replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    const next = sanitizeRecipeItems(
      [
        ...value,
        {
          ingredientId: selectedCandidate.id,
          ingredientName: selectedCandidate.name,
          ingredientSku: selectedCandidate.sku,
          ingredientType: selectedCandidate.type,
          unit: selectedCandidate.unit || 'un',
          qtyPerUnit: parsed,
        },
      ],
      currentProductId
    );
    onChange(next);
    setSelectedCandidate(null);
    setQtyInput('');
  };

  const handleUpdateQty = (ingredientId: string, rawVal: string) => {
    const parsed = Number(String(rawVal).replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    onChange(
      value.map((item) =>
        item.ingredientId === ingredientId ? { ...item, qtyPerUnit: parsed } : item
      )
    );
  };

  const handleRemove = (ingredientId: string) => {
    onChange(value.filter((item) => item.ingredientId !== ingredientId));
  };

  return (
    <Card id="recipe">
      <CardHeader
        title={
          <Stack direction="row" alignItems="center" spacing={1}>
            <span>
              {t('productionBom.recipe.title', {
                defaultValue: 'Ficha Técnica (Composição / BOM)',
              })}
            </span>
            <Label variant="soft" color={value.length > 0 ? 'success' : 'warning'}>
              {value.length > 0
                ? t('productionBom.recipe.itemsCount', {
                    count: value.length,
                    defaultValue: `${value.length} ingrediente(s)`,
                  })
                : t('productionBom.recipe.emptyBadge', { defaultValue: 'Sem ficha' })}
            </Label>
          </Stack>
        }
        subheader={t('productionBom.recipe.subheader', {
          unit: productUnit || 'un',
          defaultValue: `Defina os insumos ou semi-acabados consumidos a cada 1 ${productUnit || 'un'} vendido(a) para calcular CMV e projeção de ruptura.`,
        })}
        action={
          <IconButton onClick={() => setOpen((prev) => !prev)}>
            <Iconify icon={open ? 'eva:arrow-ios-upward-fill' : 'eva:arrow-ios-downward-fill'} />
          </IconButton>
        }
        sx={{ mb: open ? 2 : 0 }}
      />

      <Collapse in={open}>
        <Divider />
        <Stack spacing={2.5} sx={{ p: 3 }}>
          {sortedCandidates.length === 0 ? (
            <Alert severity="info">
              {t('productionBom.recipe.noCandidates', {
                defaultValue:
                  'Cadastre insumos (Matéria-Prima) ou outros produtos primeiro para montar a ficha técnica.',
              })}
            </Alert>
          ) : (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems="flex-start">
              <Autocomplete
                fullWidth
                size="small"
                options={sortedCandidates}
                value={selectedCandidate}
                onChange={(_, next) => setSelectedCandidate(next)}
                groupBy={(option) =>
                  option.type === 'raw'
                    ? t('productionBom.recipe.groupRaw', { defaultValue: 'Insumos (Matéria-Prima)' })
                    : t('productionBom.recipe.groupFinished', {
                        defaultValue: 'Semi-acabados / Produtos',
                      })
                }
                getOptionLabel={(option) =>
                  `${option.name}${option.sku ? ` (${option.sku})` : ''} — ${option.unit}`
                }
                isOptionEqualToValue={(opt, val) => opt.id === val.id}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={t('productionBom.recipe.pickIngredient', {
                      defaultValue: 'Selecionar insumo ou semi-acabado',
                    })}
                  />
                )}
              />

              <TextField
                size="small"
                label={t('productionBom.recipe.qtyPerUnit', { defaultValue: 'Qtd / un' })}
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                placeholder="0.35"
                type="number"
                inputProps={{ step: 'any', min: 0.0001 }}
                InputProps={{
                  endAdornment: selectedCandidate ? (
                    <InputAdornment position="end">{selectedCandidate.unit}</InputAdornment>
                  ) : undefined,
                }}
                sx={{ width: { xs: '100%', sm: 160 }, flexShrink: 0 }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
              />

              <Button
                variant="contained"
                color="primary"
                onClick={handleAdd}
                disabled={!selectedCandidate || !(Number(qtyInput) > 0)}
                startIcon={<Iconify icon="mingcute:add-line" />}
                sx={{ height: 40, flexShrink: 0 }}
              >
                {t('productionBom.recipe.add', { defaultValue: 'Adicionar' })}
              </Button>
            </Stack>
          )}

          {value.length > 0 && (
            <Stack spacing={1.25}>
              {costSummary.lines.map((line) => {
                const rawItem = value.find((i) => i.ingredientId === line.ingredientId);
                return (
                  <Stack
                    key={line.ingredientId}
                    direction={{ xs: 'column', sm: 'row' }}
                    alignItems={{ xs: 'stretch', sm: 'center' }}
                    justifyContent="space-between"
                    spacing={1.5}
                    sx={(theme) => ({
                      p: 1.5,
                      borderRadius: 1.25,
                      border: `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.18)}`,
                      bgcolor: 'background.neutral',
                    })}
                  >
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center">
                        <Typography variant="subtitle2" noWrap>
                          {line.ingredientName}
                        </Typography>
                        {rawItem?.ingredientType && (
                          <Label
                            variant="soft"
                            color={rawItem.ingredientType === 'raw' ? 'info' : 'secondary'}
                          >
                            {rawItem.ingredientType === 'raw' ? 'Insumo' : 'Semi-acabado'}
                          </Label>
                        )}
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        {line.hasUnitCost
                          ? `${fCurrency(line.unitCost)} / ${line.unit}`
                          : t('productionBom.recipe.noUnitCost', {
                              defaultValue: 'Sem preço de custo cadastrado no insumo',
                            })}
                      </Typography>
                    </Box>

                    <Stack direction="row" spacing={1.5} alignItems="center">
                      <TextField
                        size="small"
                        type="number"
                        defaultValue={line.qtyPerUnit}
                        key={`${line.ingredientId}-${line.qtyPerUnit}`}
                        onBlur={(e) => handleUpdateQty(line.ingredientId, e.target.value)}
                        inputProps={{ step: 'any', min: 0.0001 }}
                        InputProps={{
                          endAdornment: (
                            <InputAdornment position="end">{line.unit}</InputAdornment>
                          ),
                        }}
                        sx={{ width: 130 }}
                      />

                      <Typography
                        variant="subtitle2"
                        sx={{ minWidth: 84, textAlign: 'right' }}
                        color={line.hasUnitCost ? 'text.primary' : 'text.disabled'}
                      >
                        {line.hasUnitCost ? fCurrency(line.lineCost) : '—'}
                      </Typography>

                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => handleRemove(line.ingredientId)}
                      >
                        <Iconify icon="solar:trash-bin-trash-bold" width={16} />
                      </IconButton>
                    </Stack>
                  </Stack>
                );
              })}

              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                alignItems={{ xs: 'stretch', sm: 'center' }}
                justifyContent="space-between"
                spacing={1.5}
                sx={(theme) => ({
                  p: 2,
                  borderRadius: 1.5,
                  bgcolor: varAlpha(theme.vars.palette.primary.mainChannel, 0.08),
                  border: `1px solid ${varAlpha(theme.vars.palette.primary.mainChannel, 0.24)}`,
                })}
              >
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    {t('productionBom.recipe.theoreticalCost', {
                      defaultValue: 'Custo teórico total da ficha técnica',
                    })}
                  </Typography>
                  <Stack direction="row" spacing={1.5} alignItems="baseline">
                    <Typography variant="h6">{fCurrency(costSummary.totalCost)}</Typography>
                    {estimatedMarginPercent !== null && (
                      <Label
                        variant="soft"
                        color={
                          estimatedMarginPercent >= 40
                            ? 'success'
                            : estimatedMarginPercent >= 20
                              ? 'warning'
                              : 'error'
                        }
                      >
                        Margem est.: {fPercent(estimatedMarginPercent)}
                      </Label>
                    )}
                  </Stack>
                  {costSummary.missingCostCount > 0 && (
                    <Typography variant="caption" color="warning.main">
                      {t('productionBom.recipe.missingCostWarning', {
                        count: costSummary.missingCostCount,
                        defaultValue: `${costSummary.missingCostCount} ingrediente(s) sem custo cadastrado`,
                      })}
                    </Typography>
                  )}
                </Box>

                <Button
                  size="small"
                  variant="soft"
                  color="primary"
                  disabled={costSummary.totalCost <= 0}
                  startIcon={<Iconify icon="solar:calculator-bold-duotone" width={18} />}
                  onClick={() => onApplyCostPrice(costSummary.totalCost)}
                >
                  {t('productionBom.recipe.applyCost', {
                    defaultValue: 'Aplicar no Preço de Custo',
                  })}
                </Button>
              </Stack>
            </Stack>
          )}
        </Stack>
      </Collapse>
    </Card>
  );
}
