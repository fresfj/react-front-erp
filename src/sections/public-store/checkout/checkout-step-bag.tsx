import type { PublicStorefrontProduct } from 'src/api/firestore/online-orders';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';

import { fCurrency } from 'src/utils/format-number';

import { varAlpha } from 'src/theme/styles';

import { Iconify } from 'src/components/iconify';

import { formatComplementsSummaryText } from 'src/sections/inventory/product/complement-rules';

import { StorefrontLazyImage } from '../storefront-lazy-image';
import { HIDDEN_SCROLLBAR_X_SX } from '../public-store-helpers';

import type { PublicCartLine } from '../public-cart-context';

// ----------------------------------------------------------------------

export type CheckoutStepBagProps = {
  lines: PublicCartLine[];
  upsellProducts: PublicStorefrontProduct[];
  subtotal: number;
  deliveryFee: number;
  deliveryFeeResolved: boolean;
  deliveryType: 'pickup' | 'delivery';
  minOrderAmount?: number;
  orderNotes: string;
  onChangeOrderNotes: (val: string) => void;
  onUpdateQty: (lineKey: string, qty: number) => void;
  onRemoveLine: (lineKey: string) => void;
  onEditNotes: (line: PublicCartLine) => void;
  onAddMoreItems: () => void;
  onQuickAddProduct: (product: PublicStorefrontProduct) => void;
};

export function CheckoutStepBag({
  lines,
  upsellProducts,
  subtotal,
  deliveryFee,
  deliveryFeeResolved,
  deliveryType,
  minOrderAmount,
  orderNotes,
  onChangeOrderNotes,
  onUpdateQty,
  onRemoveLine,
  onEditNotes,
  onAddMoreItems,
  onQuickAddProduct,
}: CheckoutStepBagProps) {
  const effectiveDeliveryFee = deliveryType === 'delivery' && deliveryFeeResolved ? deliveryFee : 0;
  const displayTotal = subtotal + effectiveDeliveryFee;
  const missingMinAmount =
    minOrderAmount && minOrderAmount > 0 && subtotal < minOrderAmount
      ? minOrderAmount - subtotal
      : 0;

  return (
    <Stack spacing={2.5}>
      {/* Lista de itens da sacola */}
      <Card sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2 }}>
        <Stack divider={<Divider sx={{ borderStyle: 'dashed', my: 1.75 }} />}>
          {lines.map((line) => {
            const lineId = line.lineKey || line.productId;
            const complementsSummary = formatComplementsSummaryText(line.complements);

            return (
              <Stack key={lineId} direction="row" spacing={1.5} alignItems="flex-start">
                {/* Thumbnail 56x56 + badge verde de editar observação */}
                <Box sx={{ position: 'relative', flexShrink: 0 }}>
                  <Box
                    sx={{
                      width: 56,
                      height: 56,
                      borderRadius: 1.5,
                      overflow: 'hidden',
                      bgcolor: 'background.neutral',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: (theme) =>
                        `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
                    }}
                  >
                    <StorefrontLazyImage src={line.imageUrl} alt={line.name} iconSize={26} />
                  </Box>

                  <IconButton
                    size="small"
                    aria-label="Editar observação do item"
                    onClick={() => onEditNotes(line)}
                    sx={{
                      position: 'absolute',
                      top: -6,
                      right: -6,
                      width: 22,
                      height: 22,
                      bgcolor: 'success.main',
                      color: 'common.white',
                      boxShadow: (theme) => theme.customShadows.z4,
                      '&:hover': { bgcolor: 'success.dark' },
                    }}
                  >
                    <Iconify icon="solar:pen-bold" width={12} />
                  </IconButton>
                </Box>

                {/* Informações + controles */}
                <Stack sx={{ flex: 1, minWidth: 0 }} spacing={0.5}>
                  <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={1}>
                    <Typography
                      variant="subtitle2"
                      sx={{
                        fontWeight: 700,
                        lineHeight: 1.35,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {line.name}
                    </Typography>

                    <IconButton
                      size="small"
                      aria-label="Remover item"
                      onClick={() => onRemoveLine(lineId)}
                      sx={{ color: 'text.disabled', mt: -0.5, mr: -0.5, flexShrink: 0 }}
                    >
                      <Iconify icon="mingcute:close-line" width={16} />
                    </IconButton>
                  </Stack>

                  {complementsSummary && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{
                        display: '-webkit-box',
                        WebkitLineClamp: 3,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      + {complementsSummary}
                    </Typography>
                  )}

                  {line.notes && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      Obs: {line.notes}
                    </Typography>
                  )}

                  <Stack
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                    sx={{ pt: 0.5 }}
                  >
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, color: 'text.primary' }}>
                      {fCurrency(line.unitPrice * line.qty)}
                    </Typography>

                    {/* Pill compacto [trash/minus] qty [+] */}
                    <Stack
                      direction="row"
                      alignItems="center"
                      spacing={0.5}
                      sx={{
                        px: 0.5,
                        py: 0.25,
                        borderRadius: 10,
                        border: (theme) =>
                          `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.24)}`,
                        bgcolor: 'background.neutral',
                      }}
                    >
                      <IconButton
                        size="small"
                        aria-label={line.qty <= 1 ? 'Remover item' : 'Diminuir quantidade'}
                        onClick={() => {
                          if (line.qty <= 1) {
                            onRemoveLine(lineId);
                          } else {
                            onUpdateQty(lineId, line.qty - 1);
                          }
                        }}
                        sx={{
                          width: 26,
                          height: 26,
                          color: line.qty <= 1 ? 'error.main' : 'text.primary',
                        }}
                      >
                        <Iconify
                          icon={line.qty <= 1 ? 'solar:trash-bin-trash-bold' : 'eva:minus-fill'}
                          width={15}
                        />
                      </IconButton>

                      <Typography
                        variant="subtitle2"
                        sx={{ minWidth: 20, textAlign: 'center', fontWeight: 700 }}
                      >
                        {line.qty}
                      </Typography>

                      <IconButton
                        size="small"
                        aria-label="Aumentar quantidade"
                        onClick={() => onUpdateQty(lineId, line.qty + 1)}
                        sx={{ width: 26, height: 26, color: 'primary.main' }}
                      >
                        <Iconify icon="eva:plus-fill" width={15} />
                      </IconButton>
                    </Stack>
                  </Stack>
                </Stack>
              </Stack>
            );
          })}
        </Stack>

        <Divider sx={{ my: 2 }} />

        <Stack alignItems="center">
          <Button
            variant="text"
            color="primary"
            startIcon={<Iconify icon="eva:plus-circle-outline" width={18} />}
            onClick={onAddMoreItems}
            sx={{ fontWeight: 700 }}
          >
            Adicionar mais itens
          </Button>
        </Stack>
      </Card>

      {/* Bloco Peça também */}
      {upsellProducts.length > 0 && (
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.25 }}>
            Peça também
          </Typography>

          <Box
            sx={{
              ...HIDDEN_SCROLLBAR_X_SX,
              gap: 1.5,
              pb: 0.5,
            }}
          >
            {upsellProducts.map((product) => (
              <ButtonBase
                key={product.id}
                onClick={() => onQuickAddProduct(product)}
                sx={{
                  width: 112,
                  minWidth: 112,
                  flexShrink: 0,
                  scrollSnapAlign: 'start',
                  borderRadius: 1.5,
                  overflow: 'hidden',
                  textAlign: 'left',
                  alignItems: 'stretch',
                  flexDirection: 'column',
                  bgcolor: 'background.paper',
                  border: (theme) =>
                    `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.16)}`,
                  p: 0.75,
                  transition: 'border-color 0.15s ease, transform 0.15s ease',
                  '&:hover': {
                    borderColor: 'primary.main',
                  },
                }}
              >
                <Box
                  sx={{
                    width: '100%',
                    height: 96,
                    borderRadius: 1,
                    overflow: 'hidden',
                    bgcolor: 'background.neutral',
                    mb: 0.75,
                  }}
                >
                  <StorefrontLazyImage src={product.imageUrl} alt={product.name} iconSize={28} />
                </Box>

                <Typography
                  variant="caption"
                  sx={{
                    fontWeight: 600,
                    lineHeight: 1.3,
                    minHeight: 32,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    color: 'text.primary',
                  }}
                >
                  {product.name}
                </Typography>

                <Typography
                  variant="caption"
                  sx={{ fontWeight: 700, color: 'primary.main', mt: 0.5 }}
                >
                  {fCurrency(product.salePrice)}
                </Typography>
              </ButtonBase>
            ))}
          </Box>
        </Box>
      )}

      {/* Alerta de pedido mínimo */}
      {missingMinAmount > 0 && minOrderAmount && (
        <Alert severity="warning" sx={{ borderRadius: 1.5 }}>
          O pedido mínimo da loja é de <strong>{fCurrency(minOrderAmount)}</strong>. Faltam{' '}
          <strong>{fCurrency(missingMinAmount)}</strong> para continuar.
        </Alert>
      )}

      {/* Totais */}
      <Card sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2 }}>
        <Stack spacing={1.25}>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="body2" color="text.secondary">
              Subtotal
            </Typography>
            <Typography variant="subtitle2">{fCurrency(subtotal)}</Typography>
          </Stack>

          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="body2" color="text.secondary">
              Taxa de entrega
            </Typography>
            <Typography
              variant="subtitle2"
              sx={{
                color:
                  deliveryType === 'delivery' && !deliveryFeeResolved
                    ? 'text.secondary'
                    : deliveryFee === 0
                      ? 'success.main'
                      : 'text.primary',
                fontWeight: deliveryType === 'delivery' && !deliveryFeeResolved ? 500 : 600,
              }}
            >
              {deliveryType === 'delivery' && !deliveryFeeResolved
                ? '(a ser calculado)'
                : deliveryFee === 0
                  ? 'Grátis'
                  : fCurrency(deliveryFee)}
            </Typography>
          </Stack>

          <Divider sx={{ borderStyle: 'dashed' }} />

          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Total
            </Typography>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, color: 'primary.main' }}>
              {fCurrency(displayTotal)}
            </Typography>
          </Stack>
        </Stack>
      </Card>

      {/* Observações gerais do pedido */}
      <Card sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
          Observações?
        </Typography>
        <TextField
          fullWidth
          multiline
          minRows={2}
          placeholder="Observações sobre o pedido"
          value={orderNotes}
          onChange={(e) => onChangeOrderNotes(e.target.value)}
        />
      </Card>
    </Stack>
  );
}
