import type { Theme, SxProps } from '@mui/material/styles';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { RouterLink } from 'src/routes/components';

import { varAlpha } from 'src/theme/styles';

import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

type Severity = 'info' | 'warning' | 'error';

type Props = {
  icon?: string;
  title: string;
  description: string;
  severity?: Severity;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  actionIcon?: string;
  sx?: SxProps<Theme>;
};

const SEVERITY_ICON: Record<Severity, string> = {
  info: 'solar:info-circle-bold-duotone',
  warning: 'solar:danger-triangle-bold-duotone',
  error: 'solar:close-circle-bold-duotone',
};

export function ActionableEmptyState({
  icon,
  title,
  description,
  severity = 'info',
  actionLabel,
  actionHref,
  onAction,
  actionIcon = 'eva:arrow-ios-forward-fill',
  sx,
}: Props) {
  const buttonColor =
    severity === 'error' ? 'error' : severity === 'warning' ? 'warning' : 'primary';

  return (
    <Box
      sx={[
        (theme) => ({
          py: 4,
          px: 3,
          mx: 2.5,
          my: 2,
          borderRadius: 1.5,
          textAlign: 'center',
          border: `1px dashed ${varAlpha(theme.vars.palette[severity].mainChannel, 0.36)}`,
          bgcolor: varAlpha(theme.vars.palette[severity].mainChannel, 0.06),
        }),
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Stack spacing={1.25} alignItems="center" maxWidth={480} mx="auto">
        <Iconify
          icon={icon || SEVERITY_ICON[severity]}
          width={36}
          sx={{ color: `${severity}.main` }}
        />

        <Typography variant="subtitle1">{title}</Typography>

        <Typography variant="body2" color="text.secondary">
          {description}
        </Typography>

        {actionLabel && actionHref && (
          <Button
            component={RouterLink}
            href={actionHref}
            variant="soft"
            color={buttonColor}
            size="small"
            endIcon={<Iconify icon={actionIcon} width={16} />}
            sx={{ mt: 0.5 }}
          >
            {actionLabel}
          </Button>
        )}

        {actionLabel && !actionHref && onAction && (
          <Button
            onClick={onAction}
            variant="soft"
            color={buttonColor}
            size="small"
            startIcon={<Iconify icon={actionIcon} width={16} />}
            sx={{ mt: 0.5 }}
          >
            {actionLabel}
          </Button>
        )}
      </Stack>
    </Box>
  );
}
