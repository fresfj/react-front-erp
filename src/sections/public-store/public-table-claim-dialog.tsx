import type { PublicTableClaimableSession } from 'src/api/firestore/online-orders';

import { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

import Box from '@mui/material/Box';
import Radio from '@mui/material/Radio';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import { useTheme } from '@mui/material/styles';
import RadioGroup from '@mui/material/RadioGroup';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import DialogTitle from '@mui/material/DialogTitle';
import useMediaQuery from '@mui/material/useMediaQuery';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import FormControlLabel from '@mui/material/FormControlLabel';

import { formatPhoneBr } from 'src/utils/br-docs';

import { useTranslate } from 'src/locales';

import { Form } from 'src/components/hook-form';
import { Iconify } from 'src/components/iconify';

import { TableClaimSchema } from './public-store-validation';

import type { TableClaimFormValues } from './public-store-validation';

// ----------------------------------------------------------------------

const IS_IPHONE =
  typeof navigator !== 'undefined' && /iPhone/i.test(navigator.userAgent || '');

type Props = {
  open: boolean;
  tableNumber: string;
  initialName?: string;
  initialPhone?: string;
  claimableSessions: PublicTableClaimableSession[];
  submitting?: boolean;
  onClose: () => void;
  onIdentify: (data: { firstName: string; phone: string }) => Promise<void>;
  onClaim: (sessionId: string) => Promise<void>;
};

export function PublicTableClaimDialog({
  open,
  tableNumber,
  initialName,
  initialPhone,
  claimableSessions,
  submitting,
  onClose,
  onIdentify,
  onClaim,
}: Props) {
  const { t } = useTranslate('common');
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const hasClaimable = claimableSessions.length > 0;

  const methods = useForm<TableClaimFormValues>({
    resolver: zodResolver(TableClaimSchema),
    mode: 'onTouched',
    defaultValues: {
      firstName: '',
      phone: '',
    },
  });

  const { control, reset, handleSubmit } = methods;

  useEffect(() => {
    if (open) {
      reset({
        firstName: initialName || '',
        phone: formatPhoneBr(initialPhone || ''),
      });
      setSelectedSessionId('');
    }
  }, [open, initialName, initialPhone, reset]);

  useEffect(() => {
    if (!hasClaimable) {
      setSelectedSessionId('');
      return;
    }
    if (selectedSessionId && !claimableSessions.some((session) => session.id === selectedSessionId)) {
      setSelectedSessionId('');
    }
  }, [claimableSessions, hasClaimable, selectedSessionId]);

  const submitIdentify = handleSubmit(async (data) => {
    await onIdentify({
      firstName: data.firstName.trim(),
      phone: formatPhoneBr(data.phone),
    });
    if (selectedSessionId) {
      await onClaim(selectedSessionId);
    }
  });

  const submitClaim = handleSubmit(async (data) => {
    if (!selectedSessionId) return;
    await onIdentify({
      firstName: data.firstName.trim(),
      phone: formatPhoneBr(data.phone),
    });
    await onClaim(selectedSessionId);
  });

  return (
    <Dialog
      open={open}
      onClose={submitting ? undefined : onClose}
      fullScreen={isMobile}
      fullWidth
      maxWidth="sm"
      PaperProps={{
        sx: isMobile
          ? {
              display: 'flex',
              flexDirection: 'column',
              height: '100dvh',
            }
          : undefined,
      }}
    >
      <Form methods={methods} onSubmit={hasClaimable ? submitClaim : submitIdentify}>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            height: isMobile ? '100dvh' : 'auto',
          }}
        >
          <DialogTitle
            sx={{
              pb: 1.5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: (tTheme) => `1px solid ${tTheme.vars.palette.divider}`,
            }}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <Iconify icon="solar:clipboard-list-bold-duotone" width={24} sx={{ color: 'primary.main' }} />
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                {t('publicStore.tableClaim.title')} · Mesa {tableNumber}
              </Typography>
            </Stack>
            <IconButton onClick={onClose} disabled={submitting} size="small" aria-label="Fechar">
              <Iconify icon="mingcute:close-line" width={22} />
            </IconButton>
          </DialogTitle>

          <DialogContent sx={{ flex: 1, overflowY: 'auto', py: 2.5 }}>
            <Stack spacing={2.25}>
              <Alert severity="info" sx={{ borderRadius: 1.5, mt: 2 }}>
                {t('publicStore.tableClaim.subtitle')}
              </Alert>

              <Controller
                name="firstName"
                control={control}
                render={({ field, fieldState: { error } }) => (
                  <TextField
                    {...field}
                    fullWidth
                    required
                    label={t('publicStore.customerName')}
                    placeholder="Ex.: Carlos"
                    disabled={submitting}
                    error={Boolean(error)}
                    helperText={error?.message}
                  />
                )}
              />

              <Controller
                name="phone"
                control={control}
                render={({ field, fieldState: { error } }) => (
                  <TextField
                    {...field}
                    fullWidth
                    required
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    label={t('publicStore.customerPhone')}
                    placeholder="(11) 99999-9999"
                    onChange={(e) => field.onChange(formatPhoneBr(e.target.value))}
                    disabled={submitting}
                    error={Boolean(error)}
                    helperText={error?.message}
                  />
                )}
              />

              {hasClaimable && (
                <Stack spacing={1}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    {t('publicStore.tableClaim.pick')}
                  </Typography>
                  <RadioGroup
                    value={selectedSessionId}
                    onChange={(event) => setSelectedSessionId(event.target.value)}
                  >
                    {claimableSessions.map((session) => (
                      <FormControlLabel
                        key={session.id}
                        value={session.id}
                        disabled={submitting}
                        control={<Radio />}
                        label={
                          <Stack>
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                              {session.customerName}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {t('publicStore.tableClaim.orders', { count: session.orderCount })}
                            </Typography>
                          </Stack>
                        }
                        sx={{
                          mx: 0,
                          px: 1,
                          py: 0.5,
                          borderRadius: 1.25,
                          bgcolor: 'background.neutral',
                        }}
                      />
                    ))}
                  </RadioGroup>
                </Stack>
              )}
            </Stack>
          </DialogContent>

          <DialogActions
            sx={{
              px: { xs: 2, sm: 3 },
              pt: 1.5,
              pb: isMobile
                ? IS_IPHONE
                  ? 'max(8px, calc(16px + env(safe-area-inset-bottom)))'
                  : 'calc(16px + env(safe-area-inset-bottom))'
                : 2.5,
              borderTop: (tTheme) => `1px solid ${tTheme.vars.palette.divider}`,
              bgcolor: 'background.paper',
              gap: 1,
            }}
          >
            <Button
              sx={{ px: 4 }}
              variant="outlined"
              color="inherit"
              onClick={onClose}
              disabled={submitting}
              size="large"
            >
              {t('publicStore.cancel')}
            </Button>
            <LoadingButton
              fullWidth={isMobile}
              type="submit"
              size="large"
              variant="contained"
              color="primary"
              loading={submitting}
              disabled={hasClaimable && !selectedSessionId}
              sx={{ fontWeight: 800 }}
            >
              {hasClaimable ? t('publicStore.tableClaim.claim') : t('publicStore.tableClaim.submit')}
            </LoadingButton>
          </DialogActions>
        </Box>
      </Form>
    </Dialog>
  );
}
