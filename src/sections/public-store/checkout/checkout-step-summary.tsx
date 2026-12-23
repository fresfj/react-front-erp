import type { PublicStorefront } from 'src/api/firestore/online-orders';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import FormControlLabel from '@mui/material/FormControlLabel';

import { formatCep } from 'src/utils/br-docs';
import { fCurrency } from 'src/utils/format-number';

import { varAlpha } from 'src/theme/styles';

import { Iconify } from 'src/components/iconify';

import { formatComplementsSummaryText } from 'src/sections/inventory/product/complement-rules';

import { formatSavedAddressLine } from '../public-customer-profile';

import type { PublicCartLine } from '../public-cart-context';
import type { SavedCustomerAddress } from '../public-customer-profile';

// ----------------------------------------------------------------------

export type CheckoutStepSummaryProps = {
  store: PublicStorefront;
  isTableMode?: boolean;
  lines: PublicCartLine[];
  deliveryType: 'pickup' | 'delivery';
  selectedAddress: SavedCustomerAddress | null;
  fallbackAddressLine?: string;
  scheduleMode: 'now' | 'scheduled';
  scheduledFor?: string;
  paymentLabel: string;
  cashChangeFor?: string;
  customerName: string;
  customerPhone: string;
  orderNotes?: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  loyaltyRewardsAvailable?: number;
  redeemLoyaltyReward?: boolean;
  onToggleRedeemLoyalty?: (checked: boolean) => void;
  loyaltyDiscountAmount?: number;
  loyaltyRewardLabel?: string;
  loyaltyLoading?: boolean;
  onGoToStep: (step: 0 | 1 | 2, sectionKey?: string) => void;
};

function formatScheduledLabel(iso?: string): string {
  if (!iso) return 'Agendado';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Agendado';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `Agendado: ${dd}/${mm} às ${hh}:${min}`;
}

function formatStoreAddress(store: PublicStorefront): string {
  const addr = store.address;
  if (!addr) return `Retirada em ${store.storeName}`;
  const formatted = [
    [addr.street, addr.number ? `nº ${addr.number}` : ''].filter(Boolean).join(', '),
    addr.neighborhood,
    [addr.city, addr.state].filter(Boolean).join(' - '),
    addr.zipCode ? `CEP: ${formatCep(addr.zipCode)}` : '',
  ]
    .filter(Boolean)
    .join(' - ');
  return formatted || `Retirada em ${store.storeName}`;
}

export function CheckoutStepSummary({
  store,
  isTableMode = false,
  lines,
  deliveryType,
  selectedAddress,
  fallbackAddressLine,
  scheduleMode,
  scheduledFor,
  paymentLabel,
  cashChangeFor,
  customerName,
  customerPhone,
  orderNotes,
  subtotal,
  deliveryFee,
  total,
  loyaltyRewardsAvailable = 0,
  redeemLoyaltyReward = false,
  onToggleRedeemLoyalty,
  loyaltyDiscountAmount = 0,
  loyaltyRewardLabel,
  loyaltyLoading = false,
  onGoToStep,
}: CheckoutStepSummaryProps) {
  const addressText = isTableMode
    ? fallbackAddressLine || 'Mesa'
    : deliveryType === 'delivery'
      ? selectedAddress
        ? formatSavedAddressLine(selectedAddress)
        : fallbackAddressLine || 'Endereço não informado'
      : formatStoreAddress(store);

  const deliveryTimeText =
    scheduleMode === 'scheduled' && scheduledFor
      ? formatScheduledLabel(scheduledFor)
      : `${store.estimatedMinutes} min`;

  const trimmedChange = cashChangeFor?.trim();
  const paymentDisplayText = trimmedChange
    ? `${paymentLabel} • Troco para R$ ${trimmedChange}`
    : paymentLabel;

  const infoRows: Array<{
    key: string;
    icon: string;
    title: string;
    value: string;
    secondary?: string;
    step: 0 | 1 | 2;
  }> = [
    {
      key: 'delivery',
      icon: isTableMode
        ? 'solar:plate-bold-duotone'
        : deliveryType === 'delivery'
          ? 'solar:map-point-bold-duotone'
          : 'solar:shop-bold-duotone',
      title: isTableMode ? 'Mesa' : deliveryType === 'delivery' ? 'Entrega' : 'Retirada',
      value: addressText,
      step: 1,
    },
    {
      key: 'time',
      icon:
        scheduleMode === 'scheduled'
          ? 'solar:calendar-mark-bold-duotone'
          : 'solar:clock-circle-bold-duotone',
      title: 'Tempo de entrega',
      value: deliveryTimeText,
      step: 1,
    },
    {
      key: 'payment',
      icon: 'solar:wallet-money-bold-duotone',
      title: 'Pagamento',
      value: paymentDisplayText,
      step: 2,
    },
    {
      key: 'customer',
      icon: 'solar:user-rounded-bold-duotone',
      title: 'Suas informações',
      value: customerName || 'Cliente',
      secondary: customerPhone,
      step: 1,
    },
  ];

  return (
    <Stack spacing={2.5}>
      {/* 4 blocos informativos com Alterar */}
      <Card sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2 }}>
        <Stack divider={<Divider sx={{ borderStyle: 'dashed', my: 1.75 }} />}>
          {infoRows.map((row) => (
            <Stack
              key={row.key}
              direction="row"
              spacing={1.5}
              alignItems="flex-start"
              justifyContent="space-between"
            >
              <Iconify
                icon={row.icon}
                width={22}
                sx={{ color: 'primary.main', mt: 0.25, flexShrink: 0 }}
              />

              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                  {row.title}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                  {row.value}
                </Typography>
                {row.secondary && (
                  <Typography variant="caption" color="text.secondary" display="block">
                    {row.secondary}
                  </Typography>
                )}
              </Box>

              <Button
                size="small"
                variant="text"
                color="primary"
                onClick={() => onGoToStep(row.step, row.key)}
                sx={{ flexShrink: 0, minWidth: 'auto', px: 1, fontWeight: 600 }}
              >
                Alterar
              </Button>
            </Stack>
          ))}
        </Stack>
      </Card>

      {/* Itens do pedido */}
      <Card sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2 }}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ mb: 1.5 }}
        >
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            Itens do pedido
          </Typography>
          <Button
            size="small"
            variant="text"
            color="primary"
            onClick={() => onGoToStep(0)}
            sx={{ minWidth: 'auto', px: 1, fontWeight: 600 }}
          >
            Alterar
          </Button>
        </Stack>

        <Stack spacing={1.25}>
          {lines.map((line) => {
            const lineId = line.lineKey || line.productId;
            const complementsSummary = formatComplementsSummaryText(line.complements);

            return (
              <Box key={lineId}>
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  alignItems="flex-start"
                  spacing={2}
                >
                  <Typography variant="body2" sx={{ flex: 1 }}>
                    <Box component="span" sx={{ fontWeight: 700, mr: 0.75 }}>
                      ({line.qty})
                    </Box>
                    {line.name}
                  </Typography>

                  <Typography variant="subtitle2" sx={{ flexShrink: 0, fontWeight: 600 }}>
                    {fCurrency(line.unitPrice * line.qty)}
                  </Typography>
                </Stack>

                {complementsSummary && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: 'block', pl: 3, mt: 0.25 }}
                  >
                    + {complementsSummary}
                  </Typography>
                )}

                {line.notes && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: 'block', pl: 3, mt: 0.25 }}
                  >
                    Obs: {line.notes}
                  </Typography>
                )}
              </Box>
            );
          })}
        </Stack>

        {orderNotes?.trim() && (
          <>
            <Divider sx={{ borderStyle: 'dashed', my: 1.75 }} />
            <Typography variant="caption" color="text.secondary" display="block">
              <strong>Observações do pedido:</strong> {orderNotes.trim()}
            </Typography>
          </>
        )}
      </Card>

      {/* Resumo financeiro */}
      <Card sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
          Resumo
        </Typography>

        {loyaltyLoading && (
          <Skeleton animation="wave" variant="rounded" height={52} sx={{ mb: 1.5 }} />
        )}

        {!loyaltyLoading && loyaltyRewardsAvailable >= 1 && onToggleRedeemLoyalty && (
          <Box
            sx={{
              p: 1.5,
              mb: 1.75,
              borderRadius: 1.5,
              bgcolor: (theme) => varAlpha(theme.vars.palette.success.mainChannel, 0.08),
              border: (theme) =>
                `1px solid ${varAlpha(theme.vars.palette.success.mainChannel, 0.28)}`,
            }}
          >
            <FormControlLabel
              control={
                <Switch
                  color="success"
                  checked={redeemLoyaltyReward}
                  onChange={(_, checked) => onToggleRedeemLoyalty(checked)}
                />
              }
              label={
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    Usar recompensa fidelidade ({loyaltyRewardsAvailable}{' '}
                    {loyaltyRewardsAvailable === 1 ? 'disponível' : 'disponíveis'})
                  </Typography>
                  {loyaltyRewardLabel && (
                    <Typography variant="caption" color="text.secondary" display="block">
                      {loyaltyRewardLabel}
                    </Typography>
                  )}
                </Box>
              }
              sx={{ m: 0, width: '100%', alignItems: 'center' }}
            />
          </Box>
        )}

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
                color: deliveryType === 'pickup' || deliveryFee === 0 ? 'success.main' : 'text.primary',
              }}
            >
              {deliveryType === 'pickup' || deliveryFee === 0 ? 'Grátis' : fCurrency(deliveryFee)}
            </Typography>
          </Stack>

          {redeemLoyaltyReward && loyaltyRewardsAvailable >= 1 && (
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="body2" color="success.main" sx={{ fontWeight: 600 }}>
                {loyaltyDiscountAmount > 0 ? 'Desconto fidelidade' : 'Recompensa fidelidade'}
              </Typography>
              <Typography variant="subtitle2" color="success.main" sx={{ fontWeight: 700 }}>
                {loyaltyDiscountAmount > 0
                  ? `- ${fCurrency(loyaltyDiscountAmount)}`
                  : loyaltyRewardLabel || 'Aplicada'}
              </Typography>
            </Stack>
          )}

          <Divider sx={{ borderStyle: 'dashed' }} />

          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Total
            </Typography>
            <Typography variant="h6" sx={{ fontWeight: 700, color: 'primary.main' }}>
              {fCurrency(total)}
            </Typography>
          </Stack>
        </Stack>
      </Card>
    </Stack>
  );
}
