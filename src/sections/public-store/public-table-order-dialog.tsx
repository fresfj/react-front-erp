import { useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import TextField from '@mui/material/TextField';
import { useTheme } from '@mui/material/styles';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import LoadingButton from '@mui/lab/LoadingButton';
import DialogTitle from '@mui/material/DialogTitle';
import useMediaQuery from '@mui/material/useMediaQuery';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { formatPhoneBr } from 'src/utils/br-docs';
import { fCurrency } from 'src/utils/format-number';

import { Form } from 'src/components/hook-form';
import { Iconify } from 'src/components/iconify';

import { TableOrderSchema } from './public-store-validation';

import type { PublicCartLine } from './public-cart-context';
import type { TableOrderFormValues } from './public-store-validation';

// ----------------------------------------------------------------------

const IS_IPHONE =
  typeof navigator !== 'undefined' && /iPhone/i.test(navigator.userAgent || '');

type Props = {
  open: boolean;
  tableNumber: string;
  linkedCustomerName?: string;
  linkedCustomerPhone?: string;
  initialName?: string;
  initialPhone?: string;
  lines: PublicCartLine[];
  subtotal: number;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (data: { firstName: string; phone: string; notes?: string }) => Promise<void>;
};

export function PublicTableOrderDialog({
  open,
  tableNumber,
  linkedCustomerName,
  linkedCustomerPhone,
  initialName,
  initialPhone,
  lines,
  subtotal,
  submitting,
  onClose,
  onConfirm,
}: Props) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const isLockedToRequester = Boolean(linkedCustomerName && linkedCustomerPhone);

  const methods = useForm<TableOrderFormValues>({
    resolver: zodResolver(TableOrderSchema),
    mode: 'onTouched',
    defaultValues: {
      firstName: '',
      phone: '',
      notes: '',
    },
  });

  const { control, reset, handleSubmit } = methods;

  useEffect(() => {
    if (open) {
      reset({
        firstName: linkedCustomerName || initialName || '',
        phone: formatPhoneBr(linkedCustomerPhone || initialPhone || ''),
        notes: '',
      });
    }
  }, [open, linkedCustomerName, linkedCustomerPhone, initialName, initialPhone, reset]);

  const onSubmit = handleSubmit(async (data) => {
    await onConfirm({
      firstName: data.firstName.trim(),
      phone: formatPhoneBr(data.phone),
      notes: data.notes?.trim() || undefined,
    });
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
      <Form methods={methods} onSubmit={onSubmit}>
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
            borderBottom: (t) => `1px solid ${t.vars.palette.divider}`,
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <Iconify icon="solar:plate-bold-duotone" width={24} sx={{ color: 'primary.main' }} />
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              Enviar pedido · Mesa {tableNumber}
            </Typography>
          </Stack>
          <IconButton onClick={onClose} disabled={submitting} size="small" aria-label="Fechar">
            <Iconify icon="mingcute:close-line" width={22} />
          </IconButton>
        </DialogTitle>

        <DialogContent sx={{ flex: 1, overflowY: 'auto', py: 2.5 }}>
          <Stack spacing={2.25}>
            <Alert severity="info" sx={{ borderRadius: 1.5, mt: 2 }}>
              Seu pedido vai <strong>direto para a cozinha</strong> e a mesa continua
              aberta para novos pedidos até o fechamento da conta.
            </Alert>

            <Controller
              name="firstName"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <TextField
                  {...field}
                  fullWidth
                  required
                  label="Primeiro Nome"
                  placeholder="Ex.: Carlos"
                  disabled={submitting || isLockedToRequester}
                  error={Boolean(error)}
                  helperText={
                    error?.message ||
                    (isLockedToRequester
                      ? 'Mesa vinculada ao solicitante até o encerramento.'
                      : undefined)
                  }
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
                  label="Telefone / WhatsApp"
                  placeholder="(11) 99999-9999"
                  onChange={(e) => field.onChange(formatPhoneBr(e.target.value))}
                  disabled={submitting || isLockedToRequester}
                  error={Boolean(error)}
                  helperText={error?.message}
                />
              )}
            />

            <Controller
              name="notes"
              control={control}
              render={({ field, fieldState: { error } }) => (
                <TextField
                  {...field}
                  fullWidth
                  multiline
                  rows={2}
                  label="Observação para a cozinha (opcional)"
                  placeholder="Ex.: Sem cebola, trazer copo extra..."
                  disabled={submitting}
                  error={Boolean(error)}
                  helperText={error?.message}
                />
              )}
            />

            <Divider sx={{ borderStyle: 'dashed' }} />

            <Box>
              <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
                Itens deste pedido ({lines.reduce((acc, l) => acc + l.qty, 0)})
              </Typography>
              <Stack spacing={1}>
                {lines.map((line) => (
                  <Box
                    key={line.lineKey || line.productId}
                    sx={{
                      p: 1.25,
                      borderRadius: 1.25,
                      bgcolor: 'background.neutral',
                    }}
                  >
                    <Stack direction="row" justifyContent="space-between" spacing={1}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {line.qty}x {line.name}
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {fCurrency(line.unitPrice * line.qty)}
                      </Typography>
                    </Stack>
                    {line.complements && line.complements.length > 0 && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                        {line.complements
                          .map((c) => `+ ${c.qty > 1 ? `${c.qty}x ` : ''}${c.optionName}`)
                          .join(' · ')}
                      </Typography>
                    )}
                    {line.notes && (
                      <Typography variant="caption" color="warning.main" sx={{ display: 'block', mt: 0.25 }}>
                        Obs: {line.notes}
                      </Typography>
                    )}
                  </Box>
                ))}
              </Stack>

              <Stack
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                sx={{
                  mt: 2,
                  pt: 1.5,
                  borderTop: (t) => `1px dashed ${t.vars.palette.divider}`,
                }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                  Total deste pedido
                </Typography>
                <Typography variant="h6" color="primary.main" sx={{ fontWeight: 800 }}>
                  {fCurrency(subtotal)}
                </Typography>
              </Stack>
            </Box>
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
            borderTop: (t) => `1px solid ${t.vars.palette.divider}`,
            bgcolor: 'background.paper',
            gap: 1,
          }}
        >
          <Button sx={{ px: 4 }} variant="outlined" color="inherit" onClick={onClose} disabled={submitting} size="large">
            Cancelar
          </Button>
          <LoadingButton
            fullWidth={isMobile}
            type="submit"
            size="large"
            variant="contained"
            color="primary"
            loading={submitting}
            data-ai-action="confirm-order"
            aria-label={`Enviar pedido da mesa para a cozinha, ${fCurrency(subtotal)}`}
            startIcon={<Iconify icon="solar:fire-bold-duotone" />}
            sx={{ fontWeight: 800 }}
          >
            Enviar para a cozinha
          </LoadingButton>
        </DialogActions>
        </Box>
      </Form>
    </Dialog>
  );
}
