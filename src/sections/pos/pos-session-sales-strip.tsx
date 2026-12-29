import { useState } from 'react';

import Stack from '@mui/material/Stack';
import Skeleton from '@mui/material/Skeleton';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { fCurrency } from 'src/utils/format-number';

import { useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';

import { readSessionStripVisible, writeSessionStripVisible } from './pos-session-sales';

type Props = {
  cashChecked: boolean;
  cashOpen: boolean;
  loading: boolean;
  count: number;
  total: number;
};

export function PosSessionSalesStrip({ cashChecked, cashOpen, loading, count, total }: Props) {
  const { t } = useTranslate('common');
  const [visible, setVisible] = useState(() => readSessionStripVisible());

  const toggle = () => {
    setVisible((prev) => {
      const next = !prev;
      writeSessionStripVisible(next);
      return next;
    });
  };

  if (!cashChecked || loading) {
    return <Skeleton variant="rounded" height={56} sx={{ mb: 2 }} />;
  }

  return (
    <Stack
      direction="row"
      alignItems="center"
      spacing={1.5}
      sx={{
        mb: 2,
        px: 1.5,
        py: 1,
        borderRadius: 1.5,
        bgcolor: 'background.neutral',
      }}
    >
      <IconButton
        onClick={toggle}
        aria-label={visible ? t('pos.sessionHide') : t('pos.sessionShow')}
      >
        <Iconify icon={visible ? 'solar:eye-bold' : 'solar:eye-closed-bold'} />
      </IconButton>

      {!cashOpen ? (
        <Typography variant="subtitle2">{t('pos.sessionClosed')}</Typography>
      ) : (
        <Stack direction="row" spacing={3} sx={{ flex: 1 }}>
          <Stack>
            <Typography variant="caption" color="text.secondary">
              {t('pos.sessionSalesCount')}
            </Typography>
            <Typography variant="subtitle1">{visible ? count : '••••'}</Typography>
          </Stack>
          <Stack>
            <Typography variant="caption" color="text.secondary">
              {t('pos.sessionSalesTotal')}
            </Typography>
            <Typography variant="subtitle1" color="success.main">
              {visible ? fCurrency(total) : '••••'}
            </Typography>
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}