import type { Theme, SxProps } from '@mui/material/styles';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

export type DashboardScope = 'all_channels' | 'digital_only' | 'financial_accrual';

const SCOPE_META: Record<
  DashboardScope,
  { color: 'info' | 'primary' | 'default'; icon: string; fallback: string }
> = {
  all_channels: {
    color: 'info',
    icon: 'solar:layers-minimalistic-bold-duotone',
    fallback: 'Todas as plataformas',
  },
  digital_only: {
    color: 'primary',
    icon: 'solar:smartphone-2-bold-duotone',
    fallback: 'Só cardápio digital',
  },
  financial_accrual: {
    color: 'default',
    icon: 'solar:wallet-money-bold-duotone',
    fallback: 'Competência financeira',
  },
};

type Props = {
  scope: DashboardScope;
  sx?: SxProps<Theme>;
};

export function ScopeChip({ scope, sx }: Props) {
  const { t } = useTranslate('common');
  const meta = SCOPE_META[scope];

  return (
    <Label
      variant="soft"
      color={meta.color}
      startIcon={<Iconify icon={meta.icon} width={14} />}
      sx={{
        fontSize: 11,
        fontWeight: 600,
        height: 22,
        textTransform: 'none',
        ...sx,
      }}
    >
      {t(`dashboardAnalytics.scopes.${scope}`, { defaultValue: meta.fallback })}
    </Label>
  );
}
