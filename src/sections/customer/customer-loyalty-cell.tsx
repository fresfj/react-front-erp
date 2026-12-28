import type { LoyaltyCard } from 'src/api/firestore/loyalty';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';

import { fDate } from 'src/utils/format-time';

import { useTranslate } from 'src/locales';


// ----------------------------------------------------------------------

type Props = {
  card: LoyaltyCard | null;
  stampsGoal: number;
};

const MAX_VISIBLE_STICKERS = 10;

export function CustomerLoyaltyCell({ card, stampsGoal }: Props) {
  const { t } = useTranslate('common');

  const stampsCount = Math.max(0, Number(card?.stampsCount) || 0);
  const stampsGoalSafe = Math.max(1, stampsGoal);
  const expiresAt = card?.stampsExpiresAt ? new Date(card.stampsExpiresAt) : null;
  const expired =
    expiresAt != null &&
    !Number.isNaN(expiresAt.getTime()) &&
    expiresAt.getTime() < Date.now() &&
    stampsCount > 0;

  const filledCount = Math.min(stampsCount, MAX_VISIBLE_STICKERS);
  const remainingSlots = Math.max(0, Math.min(stampsGoalSafe - stampsCount, MAX_VISIBLE_STICKERS - filledCount));
  const overflow = Math.max(0, stampsCount - MAX_VISIBLE_STICKERS);

  const expiryTitle = expired
    ? t('loyalty.card.expired')
    : expiresAt
      ? t('loyalty.card.expiresAt', { date: fDate(expiresAt) })
      : t('loyalty.card.noExpiry', { defaultValue: 'Sem expiração' });

  if (!card) {
    return (
      <Tooltip title={t('loyalty.card.noCard')} placement="top" arrow>
        <Typography
          variant="caption"
          color="text.disabled"
          noWrap
          sx={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis' }}
        >
          {t('loyalty.card.noCardShort', { defaultValue: 'Sem cartão' })}
        </Typography>
      </Tooltip>
    );
  }

  return (
    <Tooltip title={expiryTitle} placement="top" arrow>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Stack direction="row" spacing={0.5}>
          {Array.from({ length: filledCount }).map((_, i) => (
            <Box
              key={i}
              sx={{
                width: 14,
                height: 14,
                borderRadius: 2,
                bgcolor: 'warning.main',
                border: '1px solid',
                borderColor: 'rgba(0,0,0,0.15)',
                boxShadow: (th) =>
                  `0 0 0 1px ${th.vars.palette.background.paper}`,
              }}
            />
          ))}
          {Array.from({ length: remainingSlots }).map((_, i) => (
            <Box
              key={i}
              sx={{
                width: 14,
                height: 14,
                borderRadius: 2,
                border: '1px dashed',
                borderColor: 'text.disabled',
                bgcolor: 'transparent',
              }}
            />
          ))}
          {overflow > 0 && (
            <Typography variant="body2" fontWeight={700} color="warning.main" sx={{ px: 0.5, minWidth: 16, textAlign: 'center' }}>
              +{overflow}
            </Typography>
          )}
        </Stack>
      </Box>
    </Tooltip>
  );
}
