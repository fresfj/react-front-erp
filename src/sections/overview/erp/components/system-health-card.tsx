import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';

import { RouterLink } from 'src/routes/components';

import { useTranslate } from 'src/locales';
import { varAlpha, stylesMode } from 'src/theme/styles';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';

import type { SystemHealthReport, OverallHealthStatus } from '../health-diagnostics';

// ----------------------------------------------------------------------

const STATUS_META: Record<
  OverallHealthStatus,
  {
    color: 'success' | 'warning' | 'error';
    icon: string;
    fallbackBadge: string;
  }
> = {
  healthy: {
    color: 'success',
    icon: 'solar:shield-check-bold-duotone',
    fallbackBadge: 'Saudável',
  },
  attention: {
    color: 'warning',
    icon: 'solar:danger-triangle-bold-duotone',
    fallbackBadge: 'Atenção',
  },
  critical: {
    color: 'error',
    icon: 'solar:shield-warning-bold-duotone',
    fallbackBadge: 'Ação imediata',
  },
};

type Props = {
  report: SystemHealthReport;
  maxActions?: number;
};

export function SystemHealthCard({ report, maxActions = 4 }: Props) {
  const theme = useTheme();
  const { t } = useTranslate('common');

  const meta = STATUS_META[report.status];
  const channel = theme.vars.palette[meta.color].mainChannel;
  const visibleActions = report.actions.slice(0, maxActions);

  return (
    <Card
      sx={{
        p: 2.5,
        border: `1px solid ${varAlpha(channel, 0.32)}`,
        bgcolor: varAlpha(channel, 0.06),
        [stylesMode.dark]: {
          bgcolor: varAlpha(channel, 0.1),
        },
      }}
    >
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        alignItems={{ xs: 'flex-start', md: 'center' }}
        justifyContent="space-between"
        spacing={2}
      >
        <Stack direction="row" spacing={1.75} alignItems="center">
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: 1.5,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: varAlpha(channel, 0.16),
              color: `${meta.color}.dark`,
              [stylesMode.dark]: { color: `${meta.color}.light` },
            }}
          >
            <Iconify icon={meta.icon} width={26} />
          </Box>

          <Box>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography variant="subtitle1">
                {t('dashboardAnalytics.health.title', { defaultValue: 'Saúde do Sistema' })}
              </Typography>
              <Label variant="filled" color={meta.color}>
                {t(`dashboardAnalytics.health.badge.${report.status}`, {
                  defaultValue: meta.fallbackBadge,
                })}
              </Label>
            </Stack>

            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
              {t(report.summaryKey, {
                criticals: report.criticalCount,
                warnings: report.warningCount,
                defaultValue:
                  report.status === 'healthy'
                    ? 'Operação saudável — tudo sob controle no período.'
                    : `${report.criticalCount} alerta(s) crítico(s) e ${report.warningCount} ponto(s) de atenção.`,
              })}
            </Typography>
          </Box>
        </Stack>

        {report.actions.length > 0 && (
          <Typography
            variant="overline"
            color="text.secondary"
            sx={{ flexShrink: 0, display: { xs: 'none', md: 'block' } }}
          >
            {t('dashboardAnalytics.health.whatToDoNow', { defaultValue: 'O que fazer agora' })}
          </Typography>
        )}
      </Stack>

      {visibleActions.length > 0 && (
        <>
          <Divider sx={{ borderStyle: 'dashed', my: 2 }} />

          <Box
            display="grid"
            gridTemplateColumns={{
              xs: '1fr',
              md: visibleActions.length === 1 ? '1fr' : 'repeat(2, 1fr)',
            }}
            gap={1.5}
          >
            {visibleActions.map((action) => {
              const badgeColor =
                action.severity === 'critical'
                  ? 'error'
                  : action.severity === 'warning'
                    ? 'warning'
                    : 'info';

              return (
                <Stack
                  key={action.id}
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  spacing={1.5}
                  sx={{
                    p: 1.5,
                    borderRadius: 1.25,
                    bgcolor: 'background.paper',
                    border: `1px solid ${theme.vars.palette.divider}`,
                  }}
                >
                  <Stack direction="row" spacing={1.25} alignItems="center" sx={{ minWidth: 0 }}>
                    <Iconify
                      icon={
                        action.severity === 'critical'
                          ? 'solar:danger-circle-bold'
                          : 'solar:danger-triangle-bold'
                      }
                      width={20}
                      sx={{ color: `${badgeColor}.main`, flexShrink: 0 }}
                    />

                    <ListItemText
                      primary={t(action.titleKey, action.params)}
                      secondary={t(action.descriptionKey, action.params)}
                      primaryTypographyProps={{ variant: 'subtitle2', noWrap: true }}
                      secondaryTypographyProps={{ variant: 'caption', noWrap: true }}
                    />
                  </Stack>

                  <Button
                    component={RouterLink}
                    href={action.ctaHref}
                    size="small"
                    variant="soft"
                    color={badgeColor}
                    endIcon={<Iconify icon="eva:arrow-ios-forward-fill" width={14} />}
                    sx={{ flexShrink: 0 }}
                  >
                    {t(action.ctaLabelKey)}
                  </Button>
                </Stack>
              );
            })}
          </Box>
        </>
      )}
    </Card>
  );
}
