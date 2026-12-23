
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Tooltip from '@mui/material/Tooltip';
import { useTheme } from '@mui/material/styles';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';

import { fNumber } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';
import { varAlpha } from 'src/theme/styles';

import { ScopeChip } from './scope-chip';
import { ActionableEmptyState } from './actionable-empty-state';

import type { MenuFunnelStepKey, MenuFunnelSummary } from '../menu-analytics';

// ----------------------------------------------------------------------

const SVG_HEIGHT = 152;
const MIN_BAR_PX = 34;

function formatFunnelPercentBr(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (Math.abs(value - Math.round(value)) < 0.005) {
    return `${Math.round(value)}%`;
  }
  return `${value.toFixed(2).replace('.', ',')}%`;
}

type Props = {
  funnel: MenuFunnelSummary;
  onlineStoreSlug: string | null;
};

export function MenuFunnelCard({ funnel, onlineStoreSlug }: Props) {
  const theme = useTheme();
  const { t } = useTranslate('common');

  const stepLabel = (key: MenuFunnelStepKey): string => {
    const fallbacks: Record<MenuFunnelStepKey, string> = {
      menu_view: 'Visitantes',
      product_view: 'Visualizações de produtos',
      add_to_cart: 'Adições ao carrinho',
      checkout_start: 'Inícios de checkout',
      order_completed: 'Compras realizadas',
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

  // Visual ratios normalized to the first stage (or max stage if telemetry hasn't started)
  const baseCount =
    funnel.menuViews > 0
      ? funnel.menuViews
      : Math.max(1, ...funnel.steps.map((s) => s.count));

  const ratios = funnel.steps.map((step) => {
    if (step.count <= 0) return 0;
    return Math.min(1, step.count / baseCount);
  });

  // Compute pixel heights for the continuous funnel polygon across the 5 cards
  const ratioToTopY = (ratio: number): number => {
    if (ratio <= 0) return SVG_HEIGHT - MIN_BAR_PX;
    const usable = SVG_HEIGHT - MIN_BAR_PX;
    const barPx = MIN_BAR_PX + ratio * usable;
    return Math.max(0, Math.round((SVG_HEIGHT - barPx) * 10) / 10);
  };

  const funnelGreen = theme.palette.success.dark;
  const funnelGreenSoft = varAlpha(theme.vars.palette.grey['500Channel'], 0.16);

  return (
    <Card>
      <CardHeader
        title={t('menuAnalytics.funnel.title', { defaultValue: 'Funil de conversão' })}
        subheader={t('menuAnalytics.funnel.subheader', {
          defaultValue:
            'Só o cardápio digital, do visitante à compra. As outras plataformas não entram.',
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
        <Stack spacing={2} sx={{ p: 3, pt: 2 }}>
          <Box
            sx={{
              display: 'grid',
              gap: 1.25,
              gridTemplateColumns: {
                xs: '1fr',
                sm: 'repeat(2, 1fr)',
                md: 'repeat(5, 1fr)',
              },
            }}
          >
            {funnel.steps.map((step, idx) => {
              const prevRatio = idx === 0 ? ratios[0] : ratios[idx - 1];
              const currRatio = ratios[idx];
              const leftY = ratioToTopY(prevRatio);
              const rightY = ratioToTopY(currRatio);
              const hasFill = currRatio > 0 || (idx > 0 && prevRatio > 0 && step.count > 0);
              const isDropTarget = funnel.biggestDrop?.toStep === step.key;

              const tooltipText =
                idx === 0
                  ? t('menuAnalytics.kpi.uniqueSessions', {
                      count: funnel.uniqueSessions,
                      defaultValue: `${fNumber(funnel.uniqueSessions)} sessões únicas no cardápio`,
                    })
                  : step.rateFromPrevious !== null
                    ? t('menuAnalytics.funnel.fromPrevious', {
                        rate: formatFunnelPercentBr(step.rateFromPrevious),
                        defaultValue: `${formatFunnelPercentBr(step.rateFromPrevious)} da etapa anterior`,
                      })
                    : stepLabel(step.key);

              return (
                <Tooltip key={step.key} title={tooltipText} arrow placement="top">
                  <Box
                    sx={(th) => ({
                      borderRadius: 1.5,
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      minHeight: 274,
                      bgcolor: 'background.paper',
                      border: isDropTarget
                        ? `1px solid ${varAlpha(th.vars.palette.warning.mainChannel, 0.72)}`
                        : `1px solid ${varAlpha(th.vars.palette.grey['500Channel'], 0.22)}`,
                      transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                      '&:hover': {
                        borderColor: isDropTarget ? 'warning.main' : 'success.main',
                        boxShadow: th.customShadows.z4,
                      },
                    })}
                  >
                    {/* Header da etapa */}
                    <Box sx={{ p: 2, pb: 1.5 }}>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        noWrap
                        sx={{ fontWeight: 500, mb: 0.5 }}
                      >
                        {stepLabel(step.key)}
                      </Typography>

                      <Typography variant="h5" fontWeight={700} sx={{ lineHeight: 1.2 }}>
                        {fNumber(step.count)}
                      </Typography>

                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        noWrap
                        sx={{ mt: 0.5, minHeight: 18 }}
                      >
                        {idx === 0
                          ? t('menuAnalytics.kpi.uniqueSessions', {
                              count: funnel.uniqueSessions,
                              defaultValue: `${fNumber(funnel.uniqueSessions)} sessões únicas`,
                            })
                          : step.rateFromPrevious !== null
                            ? t('menuAnalytics.funnel.fromPrevious', {
                                rate: formatFunnelPercentBr(step.rateFromPrevious),
                                defaultValue: `${formatFunnelPercentBr(step.rateFromPrevious)} da etapa ant.`,
                              })
                            : ''}
                      </Typography>
                    </Box>

                    {/* Área SVG inclinada contínua do funil */}
                    <Box
                      sx={{
                        position: 'relative',
                        width: '100%',
                        height: SVG_HEIGHT,
                        lineHeight: 0,
                      }}
                    >
                      <svg
                        viewBox={`0 0 100 ${SVG_HEIGHT}`}
                        preserveAspectRatio="none"
                        width="100%"
                        height={SVG_HEIGHT}
                        style={{ display: 'block' }}
                      >
                        <polygon
                          points={`0,${leftY} 100,${rightY} 100,${SVG_HEIGHT} 0,${SVG_HEIGHT}`}
                          fill={hasFill ? funnelGreen : funnelGreenSoft}
                        />
                      </svg>

                      <Typography
                        variant="caption"
                        fontWeight={700}
                        sx={{
                          position: 'absolute',
                          left: 12,
                          bottom: 8,
                          color: hasFill ? 'common.white' : 'text.secondary',
                          letterSpacing: 0.2,
                        }}
                      >
                        {formatFunnelPercentBr(
                          idx === 0 && step.count > 0 ? 100 : step.rateFromStart
                        )}
                      </Typography>
                    </Box>
                  </Box>
                </Tooltip>
              );
            })}
          </Box>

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
