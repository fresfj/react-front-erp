
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import LinearProgress from '@mui/material/LinearProgress';

import { paths } from 'src/routes/paths';

import { fNumber, fPercent } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';

import { Label } from 'src/components/label';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';

import type { MenuFunnelStepKey, MenuFunnelSummary } from '../menu-analytics';

// ----------------------------------------------------------------------

const STEP_COLORS: Record<MenuFunnelStepKey, 'primary' | 'info' | 'secondary' | 'warning' | 'success'> = {
  menu_view: 'primary',
  product_view: 'info',
  add_to_cart: 'secondary',
  checkout_start: 'warning',
  order_completed: 'success',
};

type Props = {
  funnel: MenuFunnelSummary;
  onlineStoreSlug: string | null;
};

export function MenuFunnelCard({ funnel, onlineStoreSlug }: Props) {
  const { t } = useTranslate('common');

  const stepLabel = (key: MenuFunnelStepKey): string => {
    const fallbacks: Record<MenuFunnelStepKey, string> = {
      menu_view: 'Visitas ao cardápio',
      product_view: 'Visualizaram um produto',
      add_to_cart: 'Adicionaram à sacola',
      checkout_start: 'Iniciaram o checkout',
      order_completed: 'Pedidos concluídos',
    };
    return t(`menuAnalytics.funnel.steps.${key}`, { defaultValue: fallbacks[key] });
  };

  const bottleneckHint = (toStep: MenuFunnelStepKey): string => {
    const fallbacks: Partial<Record<MenuFunnelStepKey, string>> = {
      product_view:
        'Poucos visitantes clicam nos itens. Revise fotos de capa, ordem das categorias e destaques.',
      add_to_cart:
        'Clientes abrem o produto mas não colocam na sacola. Revise preço, descrição e opções obrigatórias.',
      checkout_start:
        'Itens ficam parados na sacola. Verifique pedido mínimo, frete ou clareza do botão de finalizar.',
      order_completed:
        'Abandono no checkout. Revise prazo de entrega, taxas, formas de pagamento e verificação de telefone.',
    };
    return t(`menuAnalytics.funnel.bottleneckHints.${toStep}`, {
      defaultValue: fallbacks[toStep] || '',
    });
  };

  const maxCount = Math.max(1, ...funnel.steps.map((s) => s.count));

  return (
    <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardHeader
        title={t('menuAnalytics.funnel.title', { defaultValue: 'Funil do Cardápio Digital' })}
        subheader={t('menuAnalytics.funnel.subheader', {
          defaultValue: 'Jornada do cliente da abertura do link até a confirmação do pedido',
        })}
        action={<ScopeChip scope="digital_only" />}
      />

      {!funnel.hasTelemetry && funnel.ordersCompleted === 0 ? (
        <ActionableEmptyState
          severity="info"
          icon="solar:funnel-bold-duotone"
          title={t('menuAnalytics.funnel.emptyTitle', {
            defaultValue: 'Sem visitas registradas no período',
          })}
          description={t('menuAnalytics.funnel.emptyDescription', {
            defaultValue:
              'Compartilhe o link do seu Cardápio Digital com os clientes para começar a medir o funil de conversão.',
          })}
          actionLabel={
            onlineStoreSlug
              ? t('menuAnalytics.openStore', { defaultValue: 'Abrir cardápio' })
              : t('menuAnalytics.configureStore', { defaultValue: 'Configurar loja online' })
          }
          actionHref={
            onlineStoreSlug
              ? paths.publicStore.root(onlineStoreSlug)
              : paths.dashboard.account.onlineStore
          }
        />
      ) : (
        <Stack spacing={2} sx={{ p: 3, pt: 2, flexGrow: 1, justifyContent: 'space-between' }}>
          <Stack spacing={1.75}>
            {funnel.steps.map((step, idx) => {
              const color = STEP_COLORS[step.key];
              const barValue = Math.min(100, Math.round((step.count / maxCount) * 100));
              const isDropTarget = funnel.biggestDrop?.toStep === step.key;

              return (
                <Box
                  key={step.key}
                  sx={(theme) => ({
                    p: 1.25,
                    borderRadius: 1.25,
                    border: isDropTarget
                      ? `1px dashed ${varAlpha(theme.vars.palette.warning.mainChannel, 0.6)}`
                      : `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.14)}`,
                    bgcolor: isDropTarget
                      ? varAlpha(theme.vars.palette.warning.mainChannel, 0.06)
                      : 'transparent',
                  })}
                >
                  <Stack
                    direction="row"
                    alignItems="center"
                    justifyContent="space-between"
                    spacing={1}
                    sx={{ mb: 0.75 }}
                  >
                    <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                      <Label variant="soft" color={color}>
                        {idx + 1}
                      </Label>
                      <Typography variant="subtitle2" noWrap>
                        {stepLabel(step.key)}
                      </Typography>
                    </Stack>

                    <Stack direction="row" alignItems="center" spacing={1} sx={{ flexShrink: 0 }}>
                      <Typography variant="subtitle2" fontWeight={700}>
                        {fNumber(step.count)}
                      </Typography>
                      {idx > 0 && step.rateFromPrevious !== null && (
                        <Label variant="soft" color={isDropTarget ? 'warning' : 'default'}>
                          {fPercent(step.rateFromPrevious)}
                        </Label>
                      )}
                    </Stack>
                  </Stack>

                  <LinearProgress
                    variant="determinate"
                    value={barValue}
                    color={color}
                    sx={{ height: 7, borderRadius: 1 }}
                  />
                </Box>
              );
            })}
          </Stack>

          {funnel.biggestDrop && funnel.biggestDrop.dropRatePercent > 0 && (
            <Alert severity="warning" variant="outlined" sx={{ borderRadius: 1.5 }}>
              <Typography variant="subtitle2" sx={{ mb: 0.25 }}>
                {t('menuAnalytics.funnel.bottleneckTitle', {
                  from: stepLabel(funnel.biggestDrop.fromStep),
                  to: stepLabel(funnel.biggestDrop.toStep),
                  drop: funnel.biggestDrop.dropRatePercent.toFixed(1),
                  defaultValue: `Maior gargalo: ${stepLabel(funnel.biggestDrop.fromStep)} → ${stepLabel(funnel.biggestDrop.toStep)} (-${funnel.biggestDrop.dropRatePercent.toFixed(1)}%)`,
                })}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {bottleneckHint(funnel.biggestDrop.toStep)}
              </Typography>
            </Alert>
          )}
        </Stack>
      )}
    </Card>
  );
}
